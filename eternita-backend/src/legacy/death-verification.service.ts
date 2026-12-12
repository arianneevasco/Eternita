import { ConflictException, ForbiddenException, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

export const DEATH_REPORT_POLL_INTERVAL_MS = 5_000;
export const DEATH_REPORT_CLAIM_LEASE_MS = 30_000;
export const DEATH_REPORT_POLL_BATCH_SIZE = 100;

export type DeathReportStatus = "pending" | "confirmed" | "cancelled";

export interface DeathReportDocument {
  reportId: string;
  ownerUid: string;
  submittedByUid: string;
  status: DeathReportStatus;
  submittedAt: Timestamp;
  confirmAfter: Timestamp;
  confirmedAt: Timestamp | null;
  triggerState?: "scheduled" | "claimed" | "completed";
  attemptCount?: number;
  claimToken?: string | null;
  claimedBy?: string | null;
  claimedAt?: Timestamp | null;
  leaseUntil?: Timestamp | null;
  triggerCompletedAt?: Timestamp | null;
}

@Injectable()
export class DeathVerificationService implements OnModuleInit, OnModuleDestroy {
  private scheduler?: ReturnType<typeof setInterval>;
  private polling = false;
  private readonly workerId = randomUUID();

  constructor(private readonly db: Firestore = getFirestore()) {}

  onModuleInit() {
    const pollIntervalMs = this.getPollIntervalMs();
    console.info(`[DeathVerification] Worker started; polling every ${pollIntervalMs}ms`);
    this.scheduler = setInterval(() => {
      if (this.polling) return;
      this.polling = true;
      void this.confirmDueReports()
        .then((confirmed) => {
          if (confirmed > 0) console.info(`[DeathVerification] Confirmed ${confirmed} due report(s)`);
        })
        .catch((error: unknown) => {
          console.error("[DeathVerification] Poll failed", error);
        })
        .finally(() => { this.polling = false; });
    }, pollIntervalMs);
    this.scheduler.unref?.();
  }

  onModuleDestroy() {
    if (this.scheduler) clearInterval(this.scheduler);
  }

  async submitDeathReport(ownerUid: string, submittedByUid: string) {
    if (ownerUid === submittedByUid) {
      throw new ForbiddenException(CLIENT_MESSAGES.DEATH_REPORT_SELF);
    }

    return this.db.runTransaction(async (transaction) => {
      const ownerReference = this.db.collection("users").doc(ownerUid);
      const ownerSnapshot = await transaction.get(ownerReference);
      if (ownerSnapshot.exists && ownerSnapshot.data()?.deceased === true) {
        throw new ConflictException(CLIENT_MESSAGES.OWNER_ALREADY_DECEASED);
      }

      const grants = await transaction.get(ownerReference.collection("legacyRequests").where("requesterUid", "==", submittedByUid));
      const reporter = await transaction.get(this.db.collection("users").doc(submittedByUid));
      const eligible = grants.docs.some((document) =>
        ["active", "preauthorized", "released"].includes(document.data().status)
        && document.data().canReportDeath === true,
      ) || (reporter.data()?.role === "recipient"
        && reporter.data()?.ownerUid === ownerUid
        && reporter.data()?.canReportDeath === true);
      if (!eligible) {
        throw new ForbiddenException(CLIENT_MESSAGES.DEATH_REPORT_REQUIRES_GRANT);
      }

      const reports = await transaction.get(ownerReference.collection("deathReports").where("submittedByUid", "==", submittedByUid));
      if (reports.docs.some((document) => ["pending", "confirmed"].includes(document.data().status))) {
        throw new ConflictException(CLIENT_MESSAGES.DEATH_REPORT_ALREADY_ACTIVE);
      }

      const reportReference = ownerReference.collection("deathReports").doc();
      const now = Timestamp.now();
      const report: DeathReportDocument = {
        reportId: reportReference.id,
        ownerUid,
        submittedByUid,
        status: "pending",
        submittedAt: now,
        confirmAfter: Timestamp.fromMillis(now.toMillis() + this.getDelayMs()),
        confirmedAt: null,
        triggerState: "scheduled",
        attemptCount: 0,
        claimToken: null,
        claimedBy: null,
        claimedAt: null,
        leaseUntil: null,
        triggerCompletedAt: null,
      };
      transaction.create(reportReference, report);
      this.writeActivity(transaction, ownerUid, submittedByUid, "deathReportSubmitted", { reportId: report.reportId });
      return { reportId: report.reportId, status: report.status, confirmAfter: report.confirmAfter };
    });
  }

  async confirmDueReports(): Promise<number> {
    // Query due reports in order. Reports created before triggerState was added
    // remain eligible and are lazily migrated by the claim transaction.
    const now = Timestamp.now();
    const snapshot = await this.db.collectionGroup("deathReports")
      .where("status", "==", "pending")
      .where("confirmAfter", "<=", now)
      .orderBy("confirmAfter", "asc")
      .limit(DEATH_REPORT_POLL_BATCH_SIZE)
      .get();
    let confirmed = 0;
    for (const document of snapshot.docs) {
      const claimToken = await this.claimDueReport(document.ref, this.workerId);
      if (claimToken && await this.finalizeClaim(document.ref, claimToken)) confirmed += 1;
    }
    return confirmed;
  }

  /** Atomically grants one worker a lease for a due report. */
  async claimDueReport(
    reportReference: FirebaseFirestore.DocumentReference,
    claimedBy: string,
    now?: Timestamp,
  ): Promise<string | null> {
    const claimToken = randomUUID();
    return this.db.runTransaction(async (transaction) => {
      const transactionNow = now ?? Timestamp.now();
      const reportSnapshot = await transaction.get(reportReference);
      if (!reportSnapshot.exists) return null;
      const report = reportSnapshot.data() as DeathReportDocument;
      if (report.status !== "pending" || report.confirmAfter.toMillis() > transactionNow.toMillis()) return null;
      if (report.triggerState === "completed") return null;
      if (report.triggerState === "claimed" && report.leaseUntil && report.leaseUntil.toMillis() > transactionNow.toMillis()) return null;

      transaction.update(reportReference, {
        triggerState: "claimed",
        claimToken,
        claimedBy,
        claimedAt: transactionNow,
        leaseUntil: Timestamp.fromMillis(transactionNow.toMillis() + DEATH_REPORT_CLAIM_LEASE_MS),
        attemptCount: (report.attemptCount ?? 0) + 1,
      });
      return claimToken;
    });
  }

  /** Finalizes a live claim atomically; stale tokens and expired leases are no-ops. */
  async finalizeClaim(
    reportReference: FirebaseFirestore.DocumentReference,
    claimToken: string,
    now?: Timestamp,
  ): Promise<boolean> {
    return this.db.runTransaction(async (transaction) => {
      const transactionNow = now ?? Timestamp.now();
      const reportSnapshot = await transaction.get(reportReference);
      if (!reportSnapshot.exists) return false;
      const report = reportSnapshot.data() as DeathReportDocument;
      if (
        report.status !== "pending" ||
        report.triggerState !== "claimed" ||
        report.claimToken !== claimToken ||
        !report.leaseUntil ||
        report.leaseUntil.toMillis() <= transactionNow.toMillis() ||
        report.confirmAfter.toMillis() > transactionNow.toMillis()
      ) return false;

      const ownerReference = this.db.collection("users").doc(report.ownerUid);
      const policies = await transaction.get(ownerReference.collection("policies").where("status", "==", "active"));
      const grants = await transaction.get(ownerReference.collection("legacyRequests").where("status", "in", ["active", "preauthorized"]));

      transaction.update(reportReference, {
        status: "confirmed",
        confirmedAt: transactionNow,
        triggerState: "completed",
        triggerCompletedAt: transactionNow,
        claimToken: null,
        claimedBy: null,
        leaseUntil: null,
      });
      transaction.set(ownerReference, { deceased: true, deathConfirmedAt: transactionNow }, { merge: true });
      this.writeActivity(transaction, report.ownerUid, "system", "deathReportConfirmed", { reportId: report.reportId }, transactionNow);

      for (const policy of policies.docs) transaction.update(policy.ref, { status: "frozen", frozenAt: transactionNow, updatedAt: transactionNow });
      if (policies.docs.length) this.writeActivity(transaction, report.ownerUid, "system", "policiesFrozen", { reportId: report.reportId, policyIds: policies.docs.map((policy) => policy.id) }, transactionNow);

      for (const grant of grants.docs) {
        transaction.update(grant.ref, { status: "released", releasedAt: transactionNow, updatedAt: transactionNow });
        this.writeActivity(transaction, report.ownerUid, "system", "legacyGrantReleased", { reportId: report.reportId, requestId: grant.id, requesterUid: grant.data().requesterUid }, transactionNow);
      }
      return true;
    });
  }

  private getDelayMs() {
    const configured = Number(process.env.DEATH_REPORT_CONFIRMATION_DELAY_MINUTES ?? "2");
    return (Number.isFinite(configured) && configured >= 0 ? configured : 2) * 60_000;
  }

  private getPollIntervalMs() {
    const configured = Number(process.env.DEATH_REPORT_POLL_INTERVAL_MS ?? DEATH_REPORT_POLL_INTERVAL_MS);
    return Number.isFinite(configured) && configured >= 100 ? configured : DEATH_REPORT_POLL_INTERVAL_MS;
  }

  private writeActivity(transaction: FirebaseFirestore.Transaction, ownerUid: string, actorUid: string, action: string, details: Record<string, unknown>, createdAt = Timestamp.now()) {
    const activityReference = this.db.collection("users").doc(ownerUid).collection("activity").doc();
    transaction.create(activityReference, { activityId: activityReference.id, ownerUid, actorUid, action, createdAt, ...details });
  }
}
