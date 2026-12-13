import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { calculateEntryHash } from "../src/diary/entry-hash";
import { Timestamp } from "firebase-admin/firestore";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("death report HTTP integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;
  let DeathVerificationServiceClass: typeof import("../src/legacy/death-verification.service").DeathVerificationService;
  const originalPollInterval = process.env.DEATH_REPORT_POLL_INTERVAL_MS;

  const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  async function seedOwner(ownerUid: string) {
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner", deceased: false, lastSeq: 0, lastHash: "GENESIS" });
  }

  async function seedGrant(ownerUid: string, requesterUid: string, status: string, canReportDeath = false) {
    const reference = getDb().collection("users").doc(ownerUid).collection("legacyRequests").doc(uid("grant"));
    const now = new Date();
    await reference.set({
      requestId: reference.id, ownerUid, requesterUid, status,
      canReportDeath,
      decision: status === "denied" ? "denied" : ["approved", "preauthorized", "active", "released"].includes(status) ? "approved" : null,
      decisionByUid: ["denied", "approved", "preauthorized", "active", "released"].includes(status) ? ownerUid : null,
      decisionAt: null, activatedAt: status === "active" || status === "released" ? now : null,
      revokedAt: status === "revoked" ? now : null, releasedAt: status === "released" ? now : null,
      createdAt: now, updatedAt: now, requestedAt: now,
    });
    return reference.id;
  }

  async function seedPolicy(ownerUid: string) {
    const reference = getDb().collection("users").doc(ownerUid).collection("policies").doc(uid("policy"));
    const now = new Date();
    await reference.set({
      policyId: reference.id, ownerUid,
      policyText: "protocol recipient:\n  may read full of entries tagged family",
      compiledFacts: [], compiledPolicy: {}, version: 1, status: "active", createdAt: now, updatedAt: now,
    });
    return reference.id;
  }

  async function seedEntry(ownerUid: string, entryId: string, overrides: Record<string, unknown> = {}) {
    const ownerReference = getDb().collection("users").doc(ownerUid);
    const owner = (await ownerReference.get()).data() ?? {};
    const sequence = (typeof owner.lastSeq === "number" ? owner.lastSeq : 0) + 1;
    const previousHash = typeof owner.lastHash === "string" ? owner.lastHash : "GENESIS";
    const publishedAt = new Date();
    const originalText = (overrides.originalText as string | undefined) ?? "Private text";
    const title = (overrides.title as string | undefined) ?? "Family entry";
    const entryHash = calculateEntryHash({ previousHash, ownerUid, entryId, title, content: originalText, publishedAt });
    await ownerReference.collection("entries").doc(entryId).set({
      entryId, ownerUid, title, summary: "Family summary", originalText,
      finalText: originalText, people: [], tags: ["family"], isHidden: false, isDraft: false,
      sequence, previousHash, publishedAt, entryHash,
      createdAt: new Date(), updatedAt: new Date(), ...overrides,
    });
    await ownerReference.set({ lastSeq: sequence, lastHash: entryHash }, { merge: true });
  }

  async function submitDueReport(ownerUid = uid("owner"), beneficiary = uid("recipient")) {
    await seedOwner(ownerUid);
    await seedGrant(ownerUid, beneficiary, "active", true);
    const response = await request(app.getHttpServer()).post("/legacy/death-reports")
      .set("x-test-uid", beneficiary).send({ ownerUid }).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 700));
    return {
      ownerUid,
      beneficiary,
      reportId: response.body.reportId as string,
      reportReference: getDb().collection("users").doc(ownerUid).collection("deathReports").doc(response.body.reportId),
    };
  }

  beforeAll(async () => {
    process.env.DEATH_REPORT_CONFIRMATION_DELAY_MINUTES = "0.01";
    process.env.DEATH_REPORT_POLL_INTERVAL_MS = "60000";
    jest.unstable_mockModule("../src/auth/auth.guard", () => ({
      AuthGuard: class TestAuthGuard {
        async canActivate(context: any) {
          const req = context.switchToHttp().getRequest();
          const authenticatedUid = req.headers["x-test-uid"];
          if (typeof authenticatedUid !== "string" || !authenticatedUid) throw new UnauthorizedException();
          const { getDb } = await import("../src/config/firebase");
          const ref = getDb().collection("users").doc(authenticatedUid);
      if (!(await ref.get()).exists) await ref.set({ uid: authenticatedUid, role: authenticatedUid.startsWith("owner") ? "owner" : "recipient", ...(authenticatedUid.startsWith("owner") ? { lastSeq: 0, lastHash: "GENESIS" } : {}) });
          req.uid = authenticatedUid;
          return true;
        }
      },
    }));
    jest.unstable_mockModule("../src/auth/firebase-auth.service", () => ({ FirebaseAuthService: class TestFirebaseAuthService {} }));

    const { AppModule } = await import("../src/app.module");
    const config = await import("../src/config/firebase");
    const { LegacyService } = await import("../src/legacy/legacy.service");
    const { DeathVerificationService } = await import("../src/legacy/death-verification.service");
    DeathVerificationServiceClass = DeathVerificationService;
    const { GeminiService } = await import("../src/ai/gemini.service");
    getDb = config.getDb;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LegacyService).useFactory({ factory: () => new LegacyService(getDb()) })
      .overrideProvider(DeathVerificationService).useFactory({ factory: () => new DeathVerificationService(getDb()) })
      .overrideProvider(GeminiService).useValue({
        getQuestionModelName: () => "test-model",
        answerQuestion: async (_question: string, executeTool: (name: string, args: unknown) => Promise<any>) => {
          const searched = await executeTool("search_entries", { limit: 20 });
          return { answer: "[Family entry — family]", modelName: "test-model", permittedEntries: searched.permittedEntries, scannedCount: searched.scannedCount };
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (originalPollInterval === undefined) delete process.env.DEATH_REPORT_POLL_INTERVAL_MS;
    else process.env.DEATH_REPORT_POLL_INTERVAL_MS = originalPollInterval;
  });

  it("allows an eligible beneficiary to submit once and keeps the report pending before the delay", async () => {
    const owner = uid("owner");
    const beneficiary = "recipient";
    await seedOwner(owner);
    await seedGrant(owner, beneficiary, "preauthorized", true);
    await seedPolicy(owner);
    await seedEntry(owner, "preauthorized-entry");
    const locked = await request(app.getHttpServer()).get("/entries/preauthorized-entry")
      .query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    expect(locked.body.accessGranted).toBe(false);

    const response = await request(app.getHttpServer()).post("/legacy/death-reports")
      .set("x-test-uid", beneficiary).send({ ownerUid: owner }).expect(201);
    expect(response.body.status).toBe("pending");
    const status = await request(app.getHttpServer()).get(`/legacy/status/${owner}`)
      .set("x-test-uid", beneficiary).expect(200);
    expect(status.body).toMatchObject({ status: "preauthorized", deathReportStatus: "pending" });
    const report = await getDb().collection("users").doc(owner).collection("deathReports").doc(response.body.reportId).get();
    expect(report.data()?.status).toBe("pending");
    expect(report.data()).toMatchObject({
      triggerState: "scheduled",
      attemptCount: 0,
      claimToken: null,
      claimedBy: null,
      claimedAt: null,
      leaseUntil: null,
      triggerCompletedAt: null,
    });
  });

  it("rejects self-report, ineligible beneficiaries, duplicate reports, and unauthenticated requests", async () => {
    const owner = uid("owner");
    const beneficiary = "recipient";
    const notDesignated = uid("not-designated");
    await seedOwner(owner);
    await seedGrant(owner, beneficiary, "active", true);
    await seedGrant(owner, notDesignated, "preauthorized", false);

    await request(app.getHttpServer()).post("/legacy/death-reports").set("x-test-uid", owner).send({ ownerUid: owner }).expect(403);
    await request(app.getHttpServer()).post("/legacy/death-reports").set("x-test-uid", uid("stranger")).send({ ownerUid: owner }).expect(403);
    await request(app.getHttpServer()).post("/legacy/death-reports").set("x-test-uid", notDesignated).send({ ownerUid: owner }).expect(403);
    await request(app.getHttpServer()).post("/legacy/death-reports").set("x-test-uid", beneficiary).send({ ownerUid: owner }).expect(201);
    await request(app.getHttpServer()).post("/legacy/death-reports").set("x-test-uid", beneficiary).send({ ownerUid: owner }).expect(409);
    await request(app.getHttpServer()).post("/legacy/death-reports").send({ ownerUid: owner }).expect(401);
  });

  it("confirms after the simulation delay, freezes policies, and releases active and preauthorized grants", async () => {
    const owner = uid("owner");
    const beneficiary = "recipient";
    const denied = uid("denied");
    const pending = uid("pending");
    const preauthorized = uid("preauthorized");
    await seedOwner(owner);
    await seedGrant(owner, beneficiary, "active", true);
    await seedGrant(owner, denied, "denied");
    await seedGrant(owner, pending, "pending");
    await seedGrant(owner, preauthorized, "preauthorized");
    const policyId = await seedPolicy(owner);
    await seedEntry(owner, "visible");
    await seedEntry(owner, "restricted", { tags: ["private"] });
    await seedEntry(owner, "hidden", { isHidden: true });
    const report = await request(app.getHttpServer()).post("/legacy/death-reports")
      .set("x-test-uid", beneficiary).send({ ownerUid: owner }).expect(201);

    await new Promise((resolve) => setTimeout(resolve, 700));
    await app.get(DeathVerificationServiceClass).confirmDueReports();
    const db = getDb();
    const reportSnapshot = await db.collection("users").doc(owner).collection("deathReports").doc(report.body.reportId).get();
    const ownerSnapshot = await db.collection("users").doc(owner).get();
    const policySnapshot = await db.collection("users").doc(owner).collection("policies").doc(policyId).get();
    const grants = await db.collection("users").doc(owner).collection("legacyRequests").get();
    expect(reportSnapshot.data()?.status).toBe("confirmed");
    expect(ownerSnapshot.data()?.deceased).toBe(true);
    expect(ownerSnapshot.data()?.deathConfirmedAt).toBeDefined();
    expect(policySnapshot.data()?.status).toBe("frozen");
    expect(policySnapshot.data()?.frozenAt).toBeDefined();
    expect(grants.docs.find((doc) => doc.data().requesterUid === beneficiary)?.data().status).toBe("released");
    expect(grants.docs.find((doc) => doc.data().requesterUid === preauthorized)?.data().status).toBe("released");
    expect(grants.docs.find((doc) => doc.data().requesterUid === denied)?.data().status).toBe("denied");
    expect(grants.docs.find((doc) => doc.data().requesterUid === pending)?.data().status).toBe("pending");

    const ownerProfile = await request(app.getHttpServer()).get("/auth/me")
      .set("x-test-uid", owner).expect(200);
    expect(ownerProfile.body).toMatchObject({
      uid: owner,
      role: "owner",
      deceased: true,
      deathConfirmedAt: ownerSnapshot.data()?.deathConfirmedAt.toDate().toISOString(),
    });
    const triggerStatus = await request(app.getHttpServer()).get("/auth/death-trigger")
      .set("x-test-uid", owner).expect(200);
    expect(triggerStatus.body).toMatchObject({
      state: "confirmed",
      triggerDate: ownerSnapshot.data()?.deathConfirmedAt.toDate().toISOString(),
    });
    await request(app.getHttpServer()).get("/auth/death-trigger")
      .set("x-test-uid", beneficiary).expect(403);

    const visibleEntry = await request(app.getHttpServer()).get("/entries/visible")
      .query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    const restrictedEntry = await request(app.getHttpServer()).get("/entries/restricted")
      .query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    const hiddenEntry = await request(app.getHttpServer()).get("/entries/hidden")
      .query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    expect(visibleEntry.body).toMatchObject({ accessGranted: true, content: "Private text" });
    expect(restrictedEntry.body.accessGranted).toBe(false);
    expect(hiddenEntry.body.accessGranted).toBe(false);

    const ai = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", beneficiary)
      .send({ ownerUid: owner, question: "What is visible?" }).expect(201);
    expect(ai.body.selectedEntryIds).toEqual(["visible"]);

    await request(app.getHttpServer()).post("/policies")
      .set("x-test-uid", owner)
      .send({ policyText: "protocol recipient:\n  may read full of entries tagged family" })
      .expect(409);
    await request(app.getHttpServer()).patch(`/policies/${policyId}`)
      .set("x-test-uid", owner)
      .send({ policyText: "protocol recipient:\n  may read summary of entries tagged family" })
      .expect(409);
    await request(app.getHttpServer()).delete(`/policies/${policyId}`)
      .set("x-test-uid", owner).expect(409);
    await request(app.getHttpServer()).post(`/policies/${policyId}/freeze`)
      .set("x-test-uid", owner).expect(409);
  });

  it("allows policy create, update, freeze, and delete before the trigger", async () => {
    const owner = uid("owner-before-trigger");
    await seedOwner(owner);
    await getDb().collection("users").doc("recipient").set({ uid: "recipient", role: "recipient", handle: "recipient" }, { merge: true });
    const created = await request(app.getHttpServer()).post("/policies")
      .set("x-test-uid", owner)
      .send({ policyText: "protocol recipient:\n  may read full of entries tagged family" })
      .expect(201);
    await request(app.getHttpServer()).patch(`/policies/${created.body.policyId}`)
      .set("x-test-uid", owner)
      .send({ policyText: "protocol recipient:\n  may read summary of entries tagged family" })
      .expect(200);
    const activePolicy = await request(app.getHttpServer()).get("/policies/active")
      .set("x-test-uid", owner)
      .expect(200);
    expect(activePolicy.body).toMatchObject({
      policyId: created.body.policyId,
      status: "active",
      policyText: "protocol recipient:\n  may read summary of entries tagged family",
    });
    await request(app.getHttpServer()).post(`/policies/${created.body.policyId}/freeze`)
      .set("x-test-uid", owner).expect(201);
    await request(app.getHttpServer()).delete(`/policies/${created.body.policyId}`)
      .set("x-test-uid", owner).expect(200);
  });

  it("refuses recipients on policy update and delete", async () => {
    const owner = uid("owner-policy-role");
    const recipient = uid("recipient-policy-role");
    await seedOwner(owner);
    await getDb().collection("users").doc(recipient).set({ uid: recipient, role: "recipient", handle: uid("handle") });
    const policyId = await seedPolicy(owner);

    await request(app.getHttpServer()).patch(`/policies/${policyId}`)
      .set("x-test-uid", recipient)
      .send({ policyText: "protocol recipient:\n  may read summary of entries tagged family" })
      .expect(403);
    await request(app.getHttpServer()).delete(`/policies/${policyId}`)
      .set("x-test-uid", recipient)
      .expect(403);
  });

  it("recovers a due report with a fresh worker instance after a simulated restart", async () => {
    const due = await submitDueReport();
    const restartedWorker = new DeathVerificationServiceClass(getDb());

    await expect(restartedWorker.confirmDueReports()).resolves.toBe(1);
    const report = await due.reportReference.get();
    expect(report.data()).toMatchObject({ status: "confirmed", triggerState: "completed" });
    expect(report.data()?.triggerCompletedAt).toBeDefined();
  });

  it("allows two worker instances to race while confirming exactly once", async () => {
    const due = await submitDueReport();
    const first = new DeathVerificationServiceClass(getDb());
    const second = new DeathVerificationServiceClass(getDb());

    const results = await Promise.all([first.confirmDueReports(), second.confirmDueReports()]);
    expect(results.reduce((total, value) => total + value, 0)).toBe(1);
    const activities = await getDb().collection("users").doc(due.ownerUid).collection("activity").get();
    expect(activities.docs.filter((document) =>
      document.data().action === "deathReportConfirmed" && document.data().reportId === due.reportId,
    )).toHaveLength(1);
  });

  it("treats duplicate processing of a completed report as a no-op", async () => {
    const due = await submitDueReport();
    const worker = new DeathVerificationServiceClass(getDb());

    await expect(worker.confirmDueReports()).resolves.toBe(1);
    await expect(worker.confirmDueReports()).resolves.toBe(0);
    const activities = await getDb().collection("users").doc(due.ownerUid).collection("activity").get();
    expect(activities.docs.filter((document) =>
      document.data().action === "deathReportConfirmed" && document.data().reportId === due.reportId,
    )).toHaveLength(1);
  });

  it("reclaims a report after its processing lease expires", async () => {
    const due = await submitDueReport();
    const worker = new DeathVerificationServiceClass(getDb());
    const firstNow = Timestamp.now();
    const firstToken = await worker.claimDueReport(due.reportReference, "worker-one", firstNow);
    expect(firstToken).toBeTruthy();

    await due.reportReference.update({ leaseUntil: Timestamp.fromMillis(firstNow.toMillis() - 1) });
    const secondNow = Timestamp.now();
    const secondToken = await worker.claimDueReport(due.reportReference, "worker-two", secondNow);
    expect(secondToken).toBeTruthy();
    expect(secondToken).not.toBe(firstToken);
    const report = await due.reportReference.get();
    expect(report.data()).toMatchObject({ triggerState: "claimed", claimedBy: "worker-two", attemptCount: 2 });
    await expect(worker.finalizeClaim(due.reportReference, secondToken!, secondNow)).resolves.toBe(true);
  });

  it("rejects a stale claim token after another worker reclaims the report", async () => {
    const due = await submitDueReport();
    const worker = new DeathVerificationServiceClass(getDb());
    const firstNow = Timestamp.now();
    const firstToken = await worker.claimDueReport(due.reportReference, "worker-one", firstNow);
    expect(firstToken).toBeTruthy();

    await due.reportReference.update({ leaseUntil: Timestamp.fromMillis(firstNow.toMillis() - 1) });
    const secondNow = Timestamp.now();
    const currentToken = await worker.claimDueReport(due.reportReference, "worker-two", secondNow);
    expect(currentToken).toBeTruthy();
    await expect(worker.finalizeClaim(due.reportReference, firstToken!, secondNow)).resolves.toBe(false);
    await expect(worker.finalizeClaim(due.reportReference, currentToken!, secondNow)).resolves.toBe(true);
    const report = await due.reportReference.get();
    expect(report.data()).toMatchObject({ status: "confirmed", triggerState: "completed", attemptCount: 2 });
  });

  it("uses the released grant and frozen policy for diary and AI access", async () => {
    const owner = uid("owner");
    const beneficiary = "recipient";
    await seedOwner(owner);
    await seedGrant(owner, beneficiary, "released");
    const policyId = await seedPolicy(owner);
    await getDb().collection("users").doc(owner).collection("policies").doc(policyId)
      .update({ status: "frozen", frozenAt: new Date() });
    await seedEntry(owner, "visible");
    await seedEntry(owner, "hidden", { isHidden: true });
    await seedEntry(owner, "future", { releaseDate: new Date(Date.now() + 60_000).toISOString() });

    const visible = await request(app.getHttpServer()).get("/entries/visible").query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    const hidden = await request(app.getHttpServer()).get("/entries/hidden").query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    const future = await request(app.getHttpServer()).get("/entries/future").query({ ownerUid: owner, access: "full" }).set("x-test-uid", beneficiary).expect(200);
    expect(visible.body.accessGranted).toBe(true);
    expect(hidden.body.accessGranted).toBe(false);
    expect(future.body.accessGranted).toBe(false);

    const ai = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", beneficiary).send({ ownerUid: owner, question: "What is visible?" }).expect(201);
    expect(ai.body.selectedEntryIds).toEqual(["visible"]);
  });
});
