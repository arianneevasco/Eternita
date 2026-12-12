import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import { writeActivityInTransaction } from "../activity/activity.service";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

export type LegacyRequestStatus =
  | "pending"
  | "approved"
  | "preauthorized"
  | "denied"
  | "active"
  | "revoked"
  | "cancelled"
  | "released";

export type LegacyDecision = "approved" | "denied" | null;

export interface LegacyRequestDocument {
  requestId: string;
  ownerUid: string;
  requesterUid: string;
  status: LegacyRequestStatus;
  canReportDeath?: boolean;
  decision: LegacyDecision;
  decisionByUid: string | null;
  decisionAt: Timestamp | null;
  activatedAt: Timestamp | null;
  revokedAt: Timestamp | null;
  releasedAt?: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  requestedAt: Timestamp;
}

export interface LegacyRequestSafeResult {
  requestId: string;
  status: LegacyRequestStatus;
  canReportDeath?: boolean;
  decision: LegacyDecision;
  decisionAt: Timestamp | null;
  activatedAt: Timestamp | null;
  revokedAt: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface LegacyGrantResult {
  active: boolean;
}

export interface LegacyGrantState extends LegacyGrantResult {
  released: boolean;
}

const DUPLICATE_STATUSES: LegacyRequestStatus[] = ["pending", "approved", "preauthorized", "active"];

@Injectable()
export class LegacyService {
  constructor(private readonly db: Firestore = getFirestore()) {}

  async requestLegacyAccess(ownerUid: string, requesterUid: string): Promise<LegacyRequestSafeResult> {
    if (requesterUid === ownerUid) {
      throw new BadRequestException(CLIENT_MESSAGES.OWNER_CANNOT_REQUEST_OWN_DIARY);
    }

    return this.db.runTransaction(async (transaction) => {
      const existingRequests = await transaction.get(
        this.db
          .collection("users")
          .doc(ownerUid)
          .collection("legacyRequests")
          .where("requesterUid", "==", requesterUid),
      );

      const duplicate = existingRequests.docs.some((document) => {
        const data = document.data() as LegacyRequestDocument;
        return data.ownerUid === ownerUid && DUPLICATE_STATUSES.includes(data.status);
      });

      if (duplicate) {
        throw new ConflictException(CLIENT_MESSAGES.LEGACY_REQUEST_EXISTS);
      }

      const requestReference = this.db
        .collection("users")
        .doc(ownerUid)
        .collection("legacyRequests")
        .doc();
      const now = Timestamp.now();
      const requestData: LegacyRequestDocument = {
        requestId: requestReference.id,
        ownerUid,
        requesterUid,
        status: "pending",
        decision: null,
        decisionByUid: null,
        decisionAt: null,
        activatedAt: null,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
        requestedAt: now,
      };

      transaction.create(requestReference, requestData);
      writeActivityInTransaction(transaction, ownerUid, requesterUid, {
        action: "legacyAccessRequested",
        details: { requestId: requestReference.id, requesterUid, status: "pending" },
      }, now, this.db);
      return toSafeResult(requestData);
    });
  }

  async getLegacyRequestStatus(ownerUid: string, requesterUid: string): Promise<(LegacyRequestSafeResult | { status: "not_requested" | "preauthorized" | "released"; canReportDeath?: boolean }) & { deathReportStatus?: "pending" | "confirmed" }> {
    const reportSnapshotPromise = this.db.collection("users").doc(ownerUid)
      .collection("deathReports")
      .where("submittedByUid", "==", requesterUid)
      .get();
    const snapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("legacyRequests")
      .where("requesterUid", "==", requesterUid)
      .orderBy("requestedAt", "desc")
      .limit(1)
      .get();

    const reportSnapshot = await reportSnapshotPromise;
    const latestReport = reportSnapshot.docs
      .sort((a, b) => timestampMillis(b.data().submittedAt) - timestampMillis(a.data().submittedAt))[0];
    const reportStatus = latestReport?.data().status;
    const deathReportStatus = reportStatus === "pending" || reportStatus === "confirmed"
      ? reportStatus
      : undefined;
    const includeReportStatus = <T extends object>(result: T) => ({
      ...result,
      ...(deathReportStatus ? { deathReportStatus } : {}),
    });

    if (snapshot.empty) {
      const [owner, requester] = await Promise.all([
        this.db.collection("users").doc(ownerUid).get(),
        this.db.collection("users").doc(requesterUid).get(),
      ]);
      const linkedInvitee = requester.data()?.role === "recipient" && requester.data()?.ownerUid === ownerUid;
      if (linkedInvitee) return includeReportStatus({
        status: owner.data()?.deceased === true ? "released" : "preauthorized",
        canReportDeath: requester.data()?.canReportDeath === true,
      });
      return includeReportStatus({ status: "not_requested" as const });
    }

    const request = snapshot.docs[0].data() as LegacyRequestDocument;
    const safeResult = toSafeResult(request);
    // Old records may still say "active" because the previous lifecycle
    // allowed access during the owner's lifetime. Keep them dormant until the
    // death trigger is confirmed, just like newly preauthorized grants.
    if (request.status === "active") {
      const owner = await this.db.collection("users").doc(ownerUid).get();
      if (owner.data()?.deceased !== true) safeResult.status = "preauthorized";
    }
    return includeReportStatus(safeResult);
  }

  async listOwnerLegacyRequests(ownerUid: string) {
    const snapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("legacyRequests")
      .orderBy("requestedAt", "desc")
      .get();

    return snapshot.docs.map((document) => {
      const request = document.data() as LegacyRequestDocument;
      return { ...toSafeResult(request), requesterUid: request.requesterUid };
    });
  }

  async getActiveLegacyGrant(requesterUid: string, ownerUid: string): Promise<LegacyGrantResult> {
    const state = await this.getLegacyGrantState(requesterUid, ownerUid);
    return { active: state.active };
  }

  async getLegacyGrantState(requesterUid: string, ownerUid: string): Promise<LegacyGrantState> {
    if (requesterUid === ownerUid) {
      return { active: true, released: false };
    }

    const snapshot = await this.db
      .collectionGroup("legacyRequests")
      .where("requesterUid", "==", requesterUid)
      .get();

    const ownerGrants = snapshot.docs.filter((document) => document.data().ownerUid === ownerUid);
    ownerGrants.sort((a, b) => timestampMillis(b.data().requestedAt) - timestampMillis(a.data().requestedAt));
    const ownerGrant = ownerGrants[0];

    const status = ownerGrant?.data().status as LegacyRequestStatus | undefined;
    if (!ownerGrant) {
      // Existing invitees created before dormant grant records were introduced
      // remain preauthorized by their owner-linked recipient profile.
      const [owner, requester] = await Promise.all([
        this.db.collection("users").doc(ownerUid).get(),
        this.db.collection("users").doc(requesterUid).get(),
      ]);
      const linkedInvitee = requester.data()?.role === "recipient" && requester.data()?.ownerUid === ownerUid;
      const released = linkedInvitee && owner.data()?.deceased === true;
      return { active: released, released };
    }
    const owner = status === "active"
      ? await this.db.collection("users").doc(ownerUid).get()
      : undefined;
    return {
      // Invitation-backed preauthorization is intentionally dormant until the
      // death-trigger transaction changes it to "released".
      // Legacy active grants are treated as dormant while their owner is alive.
      active: status === "released" || (status === "active" && owner?.data()?.deceased === true),
      released: status === "released",
    };
  }

  approveLegacyRequest(requestId: string, authenticatedUid: string) {
    return this.transitionRequest(requestId, authenticatedUid, "owner", ["pending"], "approved", (_data, now) => ({
      decision: "approved",
      decisionByUid: authenticatedUid,
      decisionAt: now,
    }));
  }

  denyLegacyRequest(requestId: string, authenticatedUid: string) {
    return this.transitionRequest(requestId, authenticatedUid, "owner", ["pending"], "denied", (_data, now) => ({
      decision: "denied",
      decisionByUid: authenticatedUid,
      decisionAt: now,
    }));
  }

  activateLegacyRequest(requestId: string, authenticatedUid: string) {
    return this.transitionRequest(requestId, authenticatedUid, "owner", ["approved"], "preauthorized", (_data, now) => ({
      activatedAt: now,
    }));
  }

  revokeLegacyRequest(requestId: string, authenticatedUid: string) {
    return this.transitionRequest(requestId, authenticatedUid, "owner", ["approved", "preauthorized", "active", "released"], "revoked", (_data, now) => ({
      revokedAt: now,
    }));
  }

  cancelLegacyRequest(requestId: string, authenticatedUid: string) {
    return this.transitionRequest(requestId, authenticatedUid, "requester", ["pending"], "cancelled", () => ({}));
  }

  private async transitionRequest(
    requestId: string,
    authenticatedUid: string,
    role: "owner" | "requester",
    allowedStatuses: LegacyRequestStatus[],
    nextStatus: LegacyRequestStatus,
    fields: (_data: LegacyRequestDocument, now: Timestamp) => Record<string, unknown>,
  ): Promise<LegacyRequestSafeResult> {
    return this.db.runTransaction(async (transaction) => {
      const matches = await transaction.get(
        this.db.collectionGroup("legacyRequests").where("requestId", "==", requestId).limit(1),
      );

      if (matches.empty) {
        throw new NotFoundException(CLIENT_MESSAGES.LEGACY_REQUEST_NOT_FOUND);
      }

      const document = matches.docs[0];
      const data = document.data() as LegacyRequestDocument;
      const authorized = role === "owner"
        ? data.ownerUid === authenticatedUid
        : data.requesterUid === authenticatedUid;

      if (!authorized) {
        throw new ForbiddenException(CLIENT_MESSAGES.LEGACY_REQUEST_FORBIDDEN);
      }

      if (!allowedStatuses.includes(data.status)) {
        throw new ConflictException(CLIENT_MESSAGES.LEGACY_REQUEST_INVALID_TRANSITION(data.status, nextStatus));
      }

      const now = Timestamp.now();
      const changes = fields(data, now);
      transaction.update(document.ref, { ...changes, status: nextStatus, updatedAt: now });
      const eventByStatus = {
        approved: "legacyRequestApproved",
        preauthorized: "legacyGrantPreauthorized",
        denied: "legacyRequestDenied",
        active: "legacyRequestActivated",
        revoked: "legacyRequestRevoked",
        cancelled: "legacyRequestCancelled",
      } as const;
      const actorUid = role === "owner" ? data.ownerUid : data.requesterUid;
      writeActivityInTransaction(transaction, data.ownerUid, actorUid, {
        action: eventByStatus[nextStatus as keyof typeof eventByStatus],
        details: { requestId, requesterUid: data.requesterUid, status: nextStatus },
      }, now, this.db);

      return toSafeResult({
        ...data,
        ...changes,
        status: nextStatus,
        updatedAt: now,
      } as LegacyRequestDocument);
    });
  }
}

function toSafeResult(data: LegacyRequestDocument): LegacyRequestSafeResult {
  return {
    requestId: data.requestId,
    status: data.status,
      canReportDeath: data.canReportDeath === true,
    decision: data.decision,
    decisionAt: data.decisionAt,
    activatedAt: data.activatedAt,
    revokedAt: data.revokedAt,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

function timestampMillis(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  return 0;
}
