import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { getLetterReleaseId } from "../src/policy/compiler";
import { calculateEntryHash } from "../src/diary/entry-hash";
import { CLIENT_MESSAGES } from "../src/config/error-messages.constants";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("people HTTP integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;
  const geminiCalls: Array<{ question: string; entries: Array<{ entryId: string; content?: string }> }> = [];
  const summaryCalls: Array<{ kind: string; entries: Array<{ entryId: string; accessLevel: string; content?: string }> }> = [];
  let geminiFailureMode: "throw" | "malformed" | null = null;

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  async function seedEntry(
    ownerUid: string,
    entryId: string,
    overrides: Record<string, unknown> = {},
  ) {
    const ownerReference = getDb().collection("users").doc(ownerUid);
    await ownerReference.set({
      uid: ownerUid,
      role: "owner",
      deceased: false,
    }, { merge: true });
    const entry: Record<string, any> = {
      entryId,
      ownerUid,
      title: "Visible title",
      summary: "Visible summary",
      originalText: "Private final text",
      finalText: "Private final text",
      people: [],
      tags: ["family"],
      isHidden: false,
      isDraft: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
    entry.originalText = (overrides.originalText as string | undefined) ?? entry.finalText;
    entry.finalText = entry.finalText ?? entry.originalText;
    let owner = (await ownerReference.get()).data() ?? {};
    if (typeof owner.lastSeq !== "number" && typeof owner.lastHash !== "string") {
      await ownerReference.set({ lastSeq: 0, lastHash: "GENESIS" }, { merge: true });
      owner = { ...owner, lastSeq: 0, lastHash: "GENESIS" };
    }
    const publishedAt = new Date();
    if (entry.isDraft === true) {
      await ownerReference.collection("entries").doc(entryId).set(entry);
      return entry;
    }
    const sequence = (typeof owner.lastSeq === "number" ? owner.lastSeq : 0) + 1;
    const previousHash = typeof owner.lastHash === "string" ? owner.lastHash : "GENESIS";
    const entryHash = calculateEntryHash({
      previousHash, ownerUid, entryId, title: entry.title,
      content: entry.originalText, publishedAt,
    });
    Object.assign(entry, { sequence, previousHash, publishedAt, entryHash });
    await ownerReference.collection("entries").doc(entryId).set(entry);
    await ownerReference.set({ lastSeq: sequence, lastHash: entryHash }, { merge: true });
    return entry;
  }

  async function seedLegacyGrant(ownerUid: string, requesterUid: string, status: string) {
    const ownerReference = getDb().collection("users").doc(ownerUid);
    const request = ownerReference.collection("legacyRequests").doc(unique("request"));
    const now = new Date();
    if (status === "released") {
      await ownerReference.set({ deceased: true }, { merge: true });
      const activePolicies = await ownerReference.collection("policies").where("status", "==", "active").get();
      await Promise.all(activePolicies.docs.map((policy) => policy.ref.update({ status: "frozen" })));
    }
    await request.set({
      requestId: request.id,
      ownerUid,
      requesterUid,
      status,
      decision: status === "denied" ? "denied" : status === "approved" || status === "active" || status === "released" ? "approved" : null,
      decisionByUid: status === "denied" || status === "approved" || status === "active" || status === "released" ? ownerUid : null,
      decisionAt: status === "denied" || status === "approved" || status === "active" || status === "released" ? now : null,
      activatedAt: status === "active" || status === "released" ? now : null,
      releasedAt: status === "released" ? now : null,
      revokedAt: status === "revoked" ? now : null,
      createdAt: now,
      updatedAt: now,
      requestedAt: now,
    });
    return request.id;
  }

  async function seedPolicy(ownerUid: string, status = "active", policyText = `
protocol recipient:
  may read full of entries tagged family
  may not read full of entries tagged private
`) {
    const policy = getDb().collection("users").doc(ownerUid).collection("policies").doc(unique("policy"));
    const now = new Date();
    const owner = await getDb().collection("users").doc(ownerUid).get();
    const effectiveStatus = owner.data()?.deceased === true ? "frozen" : status;
    await policy.set({
      policyId: policy.id,
      ownerUid,
      policyText,
      compiledFacts: [],
      compiledPolicy: {},
      version: 1,
      status: effectiveStatus,
      createdAt: now,
      updatedAt: now,
    });
    return policy.id;
  }

  function readEntry(
    requesterUid: string,
    ownerUid: string,
    entryId: string,
    access = "full",
  ) {
    return request(app.getHttpServer())
      .get(`/entries/${entryId}`)
      .query({ ownerUid, access })
      .set("x-test-uid", requesterUid);
  }

  async function seedRegisteredAskerQuestion() {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", "protocol reader:\n  may read full of entries tagged family");
    const entry = await seedEntry(ownerUid, unique("failure-entry"), {
      entryDate: "2024-06-18",
      finalText: "REGISTERED ASKER PRIVATE FAMILY ENTRY TEXT",
      tags: ["family"],
    });
    return { ownerUid, requesterUid, entry };
  }

  function expectSafeAiFailure(response: any) {
    expect(response.body).toMatchObject({
      answer: "I cannot answer this request right now.",
      status: "error",
      error: { message: CLIENT_MESSAGES.AI_REQUEST_FAILED },
      citations: [],
      selectedEntryIds: [],
      accessLevels: {},
    });
    expect(response.body.error.message).toBe(CLIENT_MESSAGES.AI_REQUEST_FAILED);
    expect(JSON.stringify(response.body)).not.toContain("REGISTERED ASKER PRIVATE FAMILY ENTRY TEXT");
    expect(JSON.stringify(response.body)).not.toMatch(/stack|provider secret detail|database unavailable|Prolog evaluation exploded|malformed internal payload/i);
  }

  function expectNeutralPolicyDenial(response: any) {
    expect(response.body).toMatchObject({
      answer: CLIENT_MESSAGES.NEUTRAL_AI_DENIAL,
      status: "denied",
      error: { message: CLIENT_MESSAGES.NEUTRAL_AI_DENIAL },
      citations: [],
      selectedEntryIds: [],
      accessLevels: {},
    });
    expect(JSON.stringify(response.body)).not.toContain("REGISTERED ASKER PRIVATE FAMILY ENTRY TEXT");
    expect(JSON.stringify(response.body)).not.toContain("Prolog evaluation exploded");
  }

  beforeAll(async () => {
    jest.unstable_mockModule("../src/auth/auth.guard", () => ({
      AuthGuard: class TestAuthGuard {
        async canActivate(context: any) {
          const req = context.switchToHttp().getRequest();
          const uid = req.headers["x-test-uid"];
          if (typeof uid !== "string" || !uid) throw new UnauthorizedException();
          if (req.path !== "/auth/join") {
            const { getDb } = await import("../src/config/firebase");
            const ref = getDb().collection("users").doc(uid);
            if (!(await ref.get()).exists) await ref.set({ uid, role: uid.startsWith("owner") || uid.startsWith("other-owner") ? "owner" : "recipient", ...(uid.startsWith("owner") || uid.startsWith("other-owner") ? { lastSeq: 0, lastHash: "GENESIS" } : {}) });
          }
          req.uid = uid;
          return true;
        }
      },
    }));
    jest.unstable_mockModule("../src/auth/firebase-auth.service", () => ({
      FirebaseAuthService: class TestFirebaseAuthService {},
    }));

    const { AppModule } = await import("../src/app.module");
    const configModule = await import("../src/config/firebase");
    const { LegacyService } = await import("../src/legacy/legacy.service");
    getDb = configModule.getDb;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LegacyService)
      .useFactory({ factory: () => new LegacyService(getDb()) })
      .overrideProvider((await import("../src/ai/gemini.service")).GeminiService)
      .useValue({
        getQuestionModelName: () => "test-model",
        answerQuestion: async (question: string, executeTool: (name: string, args: unknown) => Promise<any>) => {
          if (geminiFailureMode === "throw") throw new Error("provider secret detail");
          if (geminiFailureMode === "malformed") return { answer: "malformed", permittedEntries: null, scannedCount: 1, modelName: "test-model" };
          const searched = await executeTool("search_entries", { query: question, limit: 20 });
          const entries = searched.permittedEntries as Array<{ entryId: string; content?: string }>;
          geminiCalls.push({ question, entries });
          return {
          answer: "The permitted entry says so. [Visible title — visible]",
          modelName: "test-model",
          tokenUsage: undefined,
          permittedEntries: entries,
          scannedCount: searched.scannedCount,
          };
        },
        summarizeEntries: async (kind: string, entries: Array<{ entryId: string; accessLevel: string; content?: string }>) => {
          summaryCalls.push({ kind, entries });
          return {
            answer: entries.map((entry) => `Memory for ${entry.entryId} [${entry.entryId} â€” ${entry.entryId} â€” 2024-03-12]`).join("; "),
            modelName: "test-model",
            tokenUsage: undefined,
          };
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  afterAll(() => { geminiFailureMode = null; });

  it("redeems an invitation exactly once and returns only safe people fields", async () => {
    const ownerUid = `owner-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const recipientUid = `recipient-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const inviteResponse = await request(app.getHttpServer())
      .post("/invites")
      .set("x-test-uid", ownerUid)
      .send({ handle: "recipient", name: "Recipient", canReportDeath: true })
      .expect(201);

    const joined = await request(app.getHttpServer())
      .post("/auth/join")
      .set("x-test-uid", recipientUid)
      .send({ code: inviteResponse.body.code, name: "Recipient Name" })
      .expect(201);

    expect(joined.body).toMatchObject({ uid: recipientUid, role: "recipient", ownerUid });

    const accessStatus = await request(app.getHttpServer())
      .get(`/legacy/status/${ownerUid}`)
      .set("x-test-uid", recipientUid)
      .expect(200);
    expect(accessStatus.body).toMatchObject({ status: "preauthorized", canReportDeath: true });
    await seedPolicy(ownerUid, "active", "protocol recipient:\n  may read full of entries tagged family");
    const familyEntry = await seedEntry(ownerUid, unique("invited-family"));
    const beforeDeath = await readEntry(recipientUid, ownerUid, familyEntry.entryId).expect(200);
    expect(beforeDeath.body.accessGranted).toBe(false);

    const duplicate = await request(app.getHttpServer())
      .post("/auth/join")
      .set("x-test-uid", `recipient-duplicate-${Date.now()}`)
      .send({ code: inviteResponse.body.code, name: "Other" })
      .expect(201);
    expect(duplicate.body).toEqual({ error: "Invalid or already used invitation code" });

    const people = await request(app.getHttpServer())
      .get("/people")
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(people.body.people[0]).toEqual({
      uid: recipientUid,
      role: "recipient",
      ownerUid,
      name: "Recipient Name",
      handle: "recipient",
      canReportDeath: true,
    });
    expect(people.body.people[0]).not.toHaveProperty("settings");
    expect(people.body.people[0]).not.toHaveProperty("deceased");

    const db = getDb();
    const inviteSnapshot = await db.collection("invites").doc(inviteResponse.body.inviteId).get();
    expect(inviteSnapshot.data()).toMatchObject({ status: "used", usedByUid: recipientUid });
    const activity = db.collection("users").doc(ownerUid).collection("activity");
    const activityDocs = (await activity.get()).docs;
    const events = activityDocs.map((doc: any) => doc.data());
    expect(events.map((event: any) => event.action).sort()).toEqual(["inviteCreated", "roleAssigned"]);
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "inviteCreated", details: { inviteId: inviteResponse.body.inviteId, role: "recipient" } }),
      expect.objectContaining({ action: "roleAssigned", details: { inviteId: inviteResponse.body.inviteId, recipientUid, role: "recipient" } }),
    ]));
    expect(JSON.stringify(events)).not.toMatch(new RegExp(`${inviteResponse.body.code}|Recipient Name|Recipient"`));
    await request(app.getHttpServer()).get("/people").set("x-test-uid", ownerUid).expect(200);
    expect((await activity.get()).size).toBe(2);
  });

  it("rejects expired invitations and concurrent redemption leaves one used invite", async () => {
    const db = getDb();
    const expiredCode = `EXPIRED-${Date.now()}`;
    await db.collection("invites").add({
      ownerUid: `owner-expired-${Date.now()}`,
      code: expiredCode,
      handle: "expired",
      name: "Expired",
      status: "pending",
      createdAt: new Date(),
      expiresAt: new Date(Date.now() - 1000),
    });

    const expired = await request(app.getHttpServer())
      .post("/auth/join")
      .set("x-test-uid", `expired-user-${Date.now()}`)
      .send({ code: expiredCode, name: "Expired" })
      .expect(201);
    expect(expired.body).toEqual({ error: "Invitation expired" });

    const code = `RACE-${Date.now()}`;
    const raceOwnerUid = `owner-race-${Date.now()}`;
    await db.collection("users").doc(raceOwnerUid).set({
      uid: raceOwnerUid,
      role: "owner",
      deceased: false,
    });
    await db.collection("invites").add({
      ownerUid: raceOwnerUid,
      code,
      handle: "race",
      name: "Race",
      status: "pending",
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    const [first, second] = await Promise.all([
      request(app.getHttpServer()).post("/auth/join").set("x-test-uid", `race-a-${Date.now()}`).send({ code, name: "A" }),
      request(app.getHttpServer()).post("/auth/join").set("x-test-uid", `race-b-${Date.now()}`).send({ code, name: "B" }),
    ]);

    expect([first.body.error, second.body.error].filter(Boolean)).toHaveLength(1);
  });

  it.each([
    ["denied", "denied"],
    ["pending", "pending"],
    ["cancelled", "cancelled"],
    ["revoked", "revoked"],
  ])("rejects a %s recipient before policy evaluation", async (_label, status) => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    const entryId = unique("entry");
    await seedEntry(ownerUid, entryId);
    await seedLegacyGrant(ownerUid, requesterUid, status);

    const response = await readEntry(requesterUid, ownerUid, entryId);

    expect(response.status).toBe(200);
    expect(response.body.accessGranted).toBe(false);
    expect(response.body).not.toHaveProperty("content");
  });

  it("rejects unauthenticated and cross-owner diary reads", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("other-owner");
    const entryId = unique("entry");
    await seedEntry(ownerUid, entryId);

    await request(app.getHttpServer())
      .get(`/entries/${entryId}`)
      .query({ ownerUid })
      .expect(401);

    const response = await readEntry("recipient", ownerUid, entryId);
    expect(response.body.accessGranted).toBe(false);

    const otherEntry = await seedEntry(otherOwnerUid, unique("other-entry"));
    const otherResponse = await readEntry("recipient", otherOwnerUid, otherEntry.entryId);
    expect(otherResponse.body.accessGranted).toBe(false);
  });

  it("enforces hidden and release-date visibility", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid);

    const hidden = await seedEntry(ownerUid, unique("hidden"), { isHidden: true });
    const future = await seedEntry(ownerUid, unique("future"), { releaseDate: "2999-01-01" });
    const released = await seedEntry(ownerUid, unique("released"), { releaseDate: "2000-01-01" });

    expect((await readEntry(requesterUid, ownerUid, hidden.entryId)).body.accessGranted).toBe(false);
    expect((await readEntry(requesterUid, ownerUid, future.entryId)).body.accessGranted).toBe(false);
    expect((await readEntry(requesterUid, ownerUid, released.entryId)).body.accessGranted).toBe(true);
  });

  it("returns only the requested existence, summary, or full access projection", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", `
protocol recipient:
  may read full of entries tagged family
`);
    const entry = await seedEntry(ownerUid, unique("projection"));

    const existence = await readEntry(requesterUid, ownerUid, entry.entryId, "existence");
    expect(existence.body).toEqual({ accessGranted: true, exists: true });

    const summary = await readEntry(requesterUid, ownerUid, entry.entryId, "summary");
    expect(summary.body).toEqual({ accessGranted: true, summary: "Visible summary" });

    const full = await readEntry(requesterUid, ownerUid, entry.entryId, "full");
    expect(full.body).toMatchObject({
      accessGranted: true,
      title: "Visible title",
      content: "Private final text",
    });
  });

  it("enforces deny precedence over an allow policy", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid);
    const entry = await seedEntry(ownerUid, unique("private"), { tags: ["private"] });

    const response = await readEntry(requesterUid, ownerUid, entry.entryId, "full");
    expect(response.body.accessGranted).toBe(false);
  });

  it("compiles all policy statements for registered people and rejects unknown references", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    const handle = `reader${Math.random().toString(36).slice(2, 8)}`;
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner", deceased: false });
    await getDb().collection("users").doc(recipientUid).set({ uid: recipientUid, role: "recipient", handle });

    const compiled = await request(app.getHttpServer()).post("/policies").set("x-test-uid", ownerUid)
      .send({ policyText: `protocol ${handle}:\n  may read full of entries tagged family\n  release letter A letter to ${handle} when date 2040-05-01\n  transfer custody to ${handle}\n  default writing mode review` })
      .expect(201);
    expect(compiled.body.compiledFacts).toEqual([
      `protocol('${recipientUid}').`,
      `letter_release('${getLetterReleaseId("A letter")}','${recipientUid}','2040-05-01').`,
      `custody_transfer('${recipientUid}').`,
      "default_writing_mode(review).",
    ]);

    const unknown = await request(app.getHttpServer()).post("/policies").set("x-test-uid", ownerUid)
      .send({ policyText: `protocol missing_person:
  may read full of entries tagged family` })
      .expect(400);
    expect(unknown.body.message).toContain('Unknown person "missing_person" referenced by policy.');
  });

  it("denies access when the policy is frozen and restricts the freeze route to the owner", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "preauthorized");
    const policyId = await seedPolicy(ownerUid);
    const entry = await seedEntry(ownerUid, unique("frozen"));

    await request(app.getHttpServer())
      .post(`/policies/${policyId}/freeze`)
      .set("x-test-uid", requesterUid)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/policies/${policyId}/freeze`)
      .set("x-test-uid", ownerUid)
      .expect(201);

    const response = await readEntry(requesterUid, ownerUid, entry.entryId);
    expect(response.body.accessGranted).toBe(false);
  });

  it("denies AI access when the recipient policy is frozen", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "preauthorized");
    const policyId = await seedPolicy(ownerUid, "active", `
protocol recipient:
  may read full of entries tagged family
`);
    await seedEntry(ownerUid, unique("frozen-ai"));

    await request(app.getHttpServer())
      .post(`/policies/${policyId}/freeze`)
      .set("x-test-uid", ownerUid)
      .expect(201);

    const response = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What is in the diary?" })
      .expect(201);

    expect(response.body.status).toBe("denied");
    expect(response.body.error.code).toBe("NO_PERMITTED_ENTRIES");
    expect(response.body.selectedEntryIds).toEqual([]);
  });

  it("uses the same active-grant and policy gate for AI access", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    const entry = await seedEntry(ownerUid, unique("ai"));
    await seedPolicy(ownerUid, "active", `
protocol recipient:
  may read full of entries tagged family
`);

    const withoutGrant = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What is in the diary?" })
      .expect(201);
    expect(withoutGrant.body.status).toBe("denied");
    expect(withoutGrant.body.error.code).toBe("NO_PERMITTED_ENTRIES");

    await seedLegacyGrant(ownerUid, requesterUid, "released");
    const allowed = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What is in the diary?" })
      .expect(201);
    expect(allowed.body.status).toBe("success");
    expect(allowed.body.selectedEntryIds).toContain(entry.entryId);

    const hidden = await seedEntry(ownerUid, unique("ai-hidden"), { isHidden: true });
    const future = await seedEntry(ownerUid, unique("ai-future"), { releaseDate: "2999-01-01" });
    const filtered = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What is in the diary?" })
      .expect(201);
    expect(filtered.body.selectedEntryIds).not.toContain(hidden.entryId);
    expect(filtered.body.selectedEntryIds).not.toContain(future.entryId);
  });

<<<<<<< HEAD
  it("lets an owner create, list, update, and delete bucket-list items", async () => {
    const ownerUid = unique("owner");
    const created = await request(app.getHttpServer()).post("/bucket-list").set("x-test-uid", ownerUid)
      .send({ title: "Visit the northern lights", notes: "Plan a winter trip" }).expect(201);
    expect(created.body).toMatchObject({
      id: expect.any(String), ownerId: ownerUid, title: "Visit the northern lights",
      notes: "Plan a winter trip", status: "open", completedAt: null,
    });
    expect(created.body.createdAt).toEqual(expect.any(String));
    expect(created.body.updatedAt).toEqual(expect.any(String));

    const listed = await request(app.getHttpServer()).get("/bucket-list").set("x-test-uid", ownerUid).expect(200);
    expect(listed.body).toContainEqual(created.body);
    const filtered = await request(app.getHttpServer()).get("/bucket-list?status=open").set("x-test-uid", ownerUid).expect(200);
    expect(filtered.body.map((item: { id: string }) => item.id)).toContain(created.body.id);

    const updated = await request(app.getHttpServer()).patch(`/bucket-list/${created.body.id}`).set("x-test-uid", ownerUid)
      .send({ title: "See the northern lights", notes: "Trip planned" }).expect(200);
    expect(updated.body).toMatchObject({ title: "See the northern lights", notes: "Trip planned", status: "open" });

    const deleted = await request(app.getHttpServer()).delete(`/bucket-list/${created.body.id}`).set("x-test-uid", ownerUid).expect(200);
    expect(deleted.body).toEqual({ id: created.body.id, deleted: true });
    const afterDelete = await request(app.getHttpServer()).get("/bucket-list").set("x-test-uid", ownerUid).expect(200);
    expect(afterDelete.body).not.toContainEqual(expect.objectContaining({ id: created.body.id }));
  });

  it("sets completedAt when an item is done and clears it when reopened", async () => {
    const ownerUid = unique("owner");
    const created = await request(app.getHttpServer()).post("/bucket-list").set("x-test-uid", ownerUid)
      .send({ title: "Finish the photo album" }).expect(201);

    const done = await request(app.getHttpServer()).patch(`/bucket-list/${created.body.id}`).set("x-test-uid", ownerUid)
      .send({ status: "done" }).expect(200);
    expect(done.body.status).toBe("done");
    expect(done.body.completedAt).toEqual(expect.any(String));

    const reopened = await request(app.getHttpServer()).patch(`/bucket-list/${created.body.id}`).set("x-test-uid", ownerUid)
      .send({ status: "open" }).expect(200);
    expect(reopened.body.status).toBe("open");
    expect(reopened.body.completedAt).toBeNull();
  });

  it("returns identical not-found responses for another owner's and a missing bucket item", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("owner");
    const created = await request(app.getHttpServer()).post("/bucket-list").set("x-test-uid", ownerUid)
      .send({ title: "Private goal" }).expect(201);

    const otherOwner = await request(app.getHttpServer()).patch(`/bucket-list/${created.body.id}`).set("x-test-uid", otherOwnerUid)
      .send({ title: "Read another owner's goal" }).expect(404);
    const missing = await request(app.getHttpServer()).patch(`/bucket-list/${unique("missing")}`).set("x-test-uid", otherOwnerUid)
      .send({ title: "Missing goal" }).expect(404);
    expect(otherOwner.status).toBe(missing.status);
    expect(otherOwner.body).toEqual(missing.body);
    expect(JSON.stringify(otherOwner.body)).not.toContain(created.body.id);
  });

  it("rejects unauthenticated bucket-list requests", async () => {
    await request(app.getHttpServer()).get("/bucket-list").expect(401);
  });

  it.each([
    [{ title: "   " }, "blank title"],
    [{ title: "x".repeat(201) }, "title over 200 characters"],
    [{ title: "Valid goal", unexpected: true }, "unknown field"],
  ])("rejects invalid bucket-list input: %s", async (body, _caseName) => {
    const ownerUid = unique("owner");
    await request(app.getHttpServer()).post("/bucket-list").set("x-test-uid", ownerUid).send(body).expect(400);
  });

  it("refuses bucket-list creates, updates, and deletes after the death trigger", async () => {
    const ownerUid = unique("owner");
    const created = await request(app.getHttpServer()).post("/bucket-list").set("x-test-uid", ownerUid)
      .send({ title: "A goal before the trigger" }).expect(201);
    await getDb().collection("users").doc(ownerUid).set({ deceased: true, deathConfirmedAt: new Date() }, { merge: true });

    await request(app.getHttpServer()).post("/bucket-list").set("x-test-uid", ownerUid)
      .send({ title: "A goal after the trigger" }).expect(409);
    await request(app.getHttpServer()).patch(`/bucket-list/${created.body.id}`).set("x-test-uid", ownerUid)
      .send({ title: "Changed after the trigger" }).expect(409);
    await request(app.getHttpServer()).delete(`/bucket-list/${created.body.id}`).set("x-test-uid", ownerUid).expect(409);
  });

  it("returns the cataloged safe fallback when Gemini throws for a registered asker", async () => {
    const { ownerUid, requesterUid } = await seedRegisteredAskerQuestion();
    geminiFailureMode = "throw";
    geminiCalls.length = 0;
    try {
      const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
        .send({ ownerUid, question: "What did he write about family?" }).expect(201);
      expectSafeAiFailure(response);
    } finally { geminiFailureMode = null; }
  });

  it("returns the cataloged safe fallback when the entry read fails for a registered asker", async () => {
    const { ownerUid, requesterUid } = await seedRegisteredAskerQuestion();
    const { AiToolsService } = await import("../src/ai/ai-tools.service");
    const tools = app.get(AiToolsService);
    const execute = jest.spyOn(tools, "execute").mockRejectedValue(new Error("database unavailable"));
    try {
      const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
        .send({ ownerUid, question: "What did he write about family?" }).expect(201);
      expectSafeAiFailure(response);
    } finally { execute.mockRestore(); }
  });

  it("returns the cataloged safe fallback when Prolog evaluation errors on the asker's access path", async () => {
    const { ownerUid, requesterUid } = await seedRegisteredAskerQuestion();
    const { PolicyEvaluationService } = await import("../src/policy/policy-evaluation.service");
    const policyEvaluation = app.get(PolicyEvaluationService);
    const evaluateAccess = jest.spyOn(policyEvaluation, "evaluateAccess").mockRejectedValue(new Error("Prolog evaluation exploded"));
    try {
      const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
        .send({ ownerUid, question: "What did he write about family?" }).expect(201);
      // Policy evaluation is fail-closed at the access-context layer, producing
      // the cataloged indistinguishable denial rather than exposing the error.
      expectNeutralPolicyDenial(response);
    } finally { evaluateAccess.mockRestore(); }
  });

  it("returns the cataloged safe fallback for malformed Gemini output", async () => {
    const { ownerUid, requesterUid } = await seedRegisteredAskerQuestion();
    geminiFailureMode = "malformed";
    try {
      const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
        .send({ ownerUid, question: "What did he write about family?" }).expect(201);
      expectSafeAiFailure(response);
    } finally { geminiFailureMode = null; }
  });

  it("returns only citations with real entry dates for permitted asker records", async () => {
    const { ownerUid, requesterUid } = await seedRegisteredAskerQuestion();
    await seedEntry(ownerUid, unique("dated-entry"), {
      entryDate: "2025-01-09",
      finalText: "A second permitted family entry.",
      tags: ["family"],
    });
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What did he write about family?" }).expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.citations.length).toBeGreaterThan(0);
    expect(response.body.citations.every((citation: string) => /\b\d{4}-\d{2}-\d{2}\b/.test(citation))).toBe(true);
    expect(response.body.citations.join(" ")).toContain("2024-06-18");
    expect(response.body.citations.join(" ")).toContain("2025-01-09");
  });

  it("maps a symbolic policy protocol to a realistic hyphenated Firebase UID for diary and AI access", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "beneficiary-user-123_ABC";
    await getDb().collection("users").doc(requesterUid).set({
      uid: requesterUid,
      role: "recipient",
      ownerUid,
      handle: "beneficiary",
    });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    const entry = await seedEntry(ownerUid, unique("mapped"));
    await request(app.getHttpServer())
      .post("/policies")
      .set("x-test-uid", ownerUid)
      .send({ policyText: "protocol beneficiary:\n  may read full of entries tagged family" })
      .expect(201);

    const diary = await readEntry(requesterUid, ownerUid, entry.entryId, "full");
    expect(diary.body.accessGranted).toBe(true);

    const ai = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What is in the family entry?" })
      .expect(201);
    expect(ai.body.status).toBe("success");
    expect(ai.body.selectedEntryIds).toContain(entry.entryId);
  });

  it.each([
    [{ question: "question" }, "missing ownerUid"],
    [{ ownerUid: "owner" }, "missing question"],
    [{ ownerUid: "", question: "question" }, "empty ownerUid"],
    [{ ownerUid: "owner", question: "" }, "empty question"],
    [{ ownerUid: 123, question: "question" }, "invalid ownerUid type"],
    [{ ownerUid: "owner", question: 123 }, "invalid question type"],
    [{ ownerUid: "owner", question: "question", unexpected: true }, "unexpected field"],
  ])("rejects malformed AI request: %s", async (body, _caseName) => {
    await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", "recipient")
      .send(body)
      .expect(400);
  });

  it("returns the same neutral response for an unknown owner as for no grant", async () => {
    await seedEntry("owner", unique("no-grant"));
    await seedPolicy("owner");

    const missing = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", "recipient")
      .send({ ownerUid: unique("missing-owner"), question: "question" })
      .expect(201);
    const noGrant = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", "recipient")
      .send({ ownerUid: "owner", question: "question" })
      .expect(201);
    expect(missing.body).toEqual(noGrant.body);
  });

  it("rejects unauthenticated AI requests", async () => {
    await request(app.getHttpServer())
      .post("/ai/ask")
      .send({ ownerUid: unique("owner"), question: "question" })
      .expect(401);
  });

  it.each([
    ["denied", "denied"],
    ["pending", "pending"],
    ["cancelled", "cancelled"],
    ["revoked", "revoked"],
  ])("rejects a %s recipient before AI context loading", async (_label, status) => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedEntry(ownerUid, unique("ai-denied"));
    await seedPolicy(ownerUid);
    await seedLegacyGrant(ownerUid, requesterUid, status);

    const response = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "question" })
      .expect(201);
    expect(response.body.status).toBe("denied");
    expect(response.body.error.code).toBe("NO_PERMITTED_ENTRIES");
  });

  it.each([
    ["existence", "exists", "Private final text"],
    ["summary", "summary", "Private final text"],
    ["full", "content", undefined],
  ])("uses the policy access level %s without overexposing content", async (accessLevel, responseField, forbiddenContent) => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", `
protocol recipient:
  may read ${accessLevel} of entries tagged family
`);
    const entry = await seedEntry(ownerUid, unique("ai-access"));

    const response = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "question" })
      .expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.accessLevels[entry.entryId]).toBe(accessLevel);
    expect(response.body.answer).toBeDefined();
    expect(response.body).not.toHaveProperty(responseField);
    if (forbiddenContent) expect(response.body.answer).not.toContain(forbiddenContent);
  });

  it("keeps hidden and future entries out of AI context while scanning the full collection", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid);
    for (let index = 0; index < 51; index += 1) {
      await seedEntry(ownerUid, `ai-${index}`, index === 0
        ? { isHidden: true }
        : index === 1
          ? { releaseDate: "2999-01-01" }
          : {});
    }

    const response = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "question" })
      .expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.selectedEntryIds).toHaveLength(20);
    expect(response.body.selectedEntryIds).not.toContain("ai-0");
    expect(response.body.selectedEntryIds).not.toContain("ai-1");
  });

  it("fails closed without truncation when the 500-entry scan ceiling is exceeded", async () => {
    const ownerUid = unique("owner");
    const requesterUid = "recipient";
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid);
    for (let index = 0; index < 501; index += 1) {
      await seedEntry(ownerUid, `raw-limit-${index}`);
    }
    const beforeCalls = geminiCalls.length;
    const response = await request(app.getHttpServer())
      .post("/ai/ask")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What did he write?" })
      .expect(201);
    expect(response.body.status).toBe("error");
    expect(response.body.error.code).toBe("AI_BACKEND_ERROR");
    expect(geminiCalls).toHaveLength(beforeCalls);
  });

  it("processes all 500 candidates at the scan ceiling and records the scan size", async () => {
    const ownerUid = unique("owner");
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner", name: "Owner", aliases: ["Owner"], lastSeq: 0, lastHash: "GENESIS" });
    const batch = getDb().batch();
    const collection = getDb().collection("users").doc(ownerUid).collection("entries");
    let previousHash = "GENESIS";
    const publishedAt = new Date();
    for (let index = 0; index < 500; index += 1) {
      const entryId = `ceiling-${index}`;
      const sequence = index + 1;
      const entryHash = calculateEntryHash({ previousHash, ownerUid, entryId, title: "", content: "", publishedAt });
      batch.set(collection.doc(`ceiling-${index}`), {
        entryId, ownerUid, title: "", originalText: "", finalText: "", writingMode: "verbatim",
        entryDate: "2026-01-01", people: ["Owner"], tags: [], isHidden: false, isDraft: false,
        createdAt: publishedAt, publishedAt, sequence, previousHash, entryHash,
      });
      previousHash = entryHash;
    }
    await batch.commit();
    await getDb().collection("users").doc(ownerUid).set({ lastSeq: 500, lastHash: previousHash }, { merge: true });
    geminiCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", ownerUid)
      .send({ ownerUid, question: "Did he ever write about me?" }).expect(201);
    expect(response.body.answer).toContain("500 permitted entries");
    expect(response.body.selectedEntryIds).toEqual([]);
    expect(geminiCalls).toHaveLength(0);
    const logs = await getDb().collection("users").doc(ownerUid).collection("aiUseLogs").get();
    expect(logs.docs.some((doc) => doc.data().scanSize === 500)).toBe(true);
    expect(logs.docs.some((doc) => doc.data().permittedEntryCount === 500)).toBe(true);
  });

  it("returns count-only results for permitted entries matching the asker's profile identity", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", name: "Maria Santos", handle: "maria", aliases: ["Mimi"] });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", "protocol maria:\n  may read existence of entries tagged family");
    await seedEntry(ownerUid, unique("about-maria"), { people: ["Mimi"], finalText: "secret diary words" });
    geminiCalls.length = 0;

    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "Did he ever write about me?" }).expect(201);
    expect(response.body.answer).toMatch(/1 permitted entry/);
    expect(JSON.stringify(response.body)).not.toContain("secret diary words");
    expect(geminiCalls).toHaveLength(0);
    expect(summaryCalls).toHaveLength(0);
  });

  it("returns identical neutral denials for an unpermitted topic and a person with no protocol", async () => {
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" });
    const firstOwner = unique("owner");
    await seedLegacyGrant(firstOwner, requesterUid, "released");
    await seedPolicy(firstOwner, "active", "protocol reader:\n  may read full of entries tagged family");
    await seedEntry(firstOwner, unique("unpermitted-topic"), { tags: ["health"], finalText: "private health content" });
    const unpermitted = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid: firstOwner, question: "What did he write about health?" }).expect(201);

    const secondOwner = unique("owner");
    await seedLegacyGrant(secondOwner, requesterUid, "released");
    await seedEntry(secondOwner, unique("no-protocol"), { finalText: "private unrelated content" });
    const noProtocol = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid: secondOwner, question: "What did he write about family?" }).expect(201);
    expect(unpermitted.status).toBe(noProtocol.status);
    expect(JSON.stringify(unpermitted.body)).toBe(JSON.stringify(noProtocol.body));
  });

  it("refuses a pre-release letter neutrally unless policy names the asker, then gives only its opening date", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" }, { merge: true });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    const title = "Letter for reader";
    await seedPolicy(ownerUid, "active", `protocol reader:\n  release letter "${title}" to reader when date 2999-01-01\n  may read full of entries tagged family`);
    await seedEntry(ownerUid, unique("future-letter"), {
      entryType: "LETTERENTRY", recipientId: requesterUid, isDraft: false,
      title, entryDate: "2026-11-26", releaseDate: "2999-01-01", finalText: "LETTER SECRET",
    });
    geminiCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "Show me the letter" }).expect(201);
    expect(response.body.status).toBe("denied");
    expect(response.body.answer).toBe("This letter opens on 2999-01-01.");
    expect(response.body.answer).not.toContain("LETTER SECRET");
    expect(geminiCalls).toHaveLength(0);

    const unnamedOwner = unique("owner");
    await seedLegacyGrant(unnamedOwner, requesterUid, "released");
    await seedEntry(unnamedOwner, unique("unnamed-letter"), { title: "Unscheduled letter", releaseDate: "2999-01-01", finalText: "SECRET" });
    const unnamed = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid: unnamedOwner, question: "Show me the letter" }).expect(201);
    expect(unnamed.body.answer).toBe("I cannot answer because no permitted records are available.");
  });

  it("returns the exact neutral denial without a date for draft, other-recipient, no-grant, or out-of-policy letters", async () => {
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" });
    const expectedNeutralBody = {
      answer: "I cannot answer because no permitted records are available.",
      status: "denied",
      error: {
        code: "NO_PERMITTED_ENTRIES",
        message: "I cannot answer because no permitted records are available.",
      },
      citations: [],
      selectedEntryIds: [],
      accessLevels: {},
    };
    const expectNeutralDenial = async (ownerUid: string) => {
      const response = await request(app.getHttpServer()).post("/ai/ask")
        .set("x-test-uid", requesterUid)
        .send({ ownerUid, question: "Show me the letter" })
        .expect(201);
      expect(response.status).toBe(201);
      expect(JSON.stringify(response.body)).toBe(JSON.stringify(expectedNeutralBody));
      expect(JSON.stringify(response.body)).not.toContain("2999-01-01");
    };

    const draftOwner = unique("owner");
    await seedLegacyGrant(draftOwner, requesterUid, "released");
    await seedPolicy(draftOwner, "active", `protocol reader:\n  release letter "Draft letter" to reader when date 2999-01-01\n  may read full of entries tagged family`);
    await seedEntry(draftOwner, unique("draft-letter"), {
      entryType: "LETTERENTRY", recipientId: requesterUid, isDraft: true,
      title: "Draft letter", releaseDate: "2999-01-01", tags: ["family"],
    });
    await expectNeutralDenial(draftOwner);

    const otherRecipientOwner = unique("owner");
    await seedLegacyGrant(otherRecipientOwner, requesterUid, "released");
    await seedPolicy(otherRecipientOwner, "active", `protocol reader:\n  release letter "Other person's letter" to reader when date 2999-01-01\n  may read full of entries tagged family`);
    await seedEntry(otherRecipientOwner, unique("other-recipient-letter"), {
      entryType: "LETTERENTRY", recipientId: unique("different-recipient"), isDraft: false,
      title: "Other person's letter", releaseDate: "2999-01-01", tags: ["family"],
    });
    await expectNeutralDenial(otherRecipientOwner);

    const noGrantOwner = unique("owner");
    await seedPolicy(noGrantOwner, "active", `protocol reader:\n  release letter "No-grant letter" to reader when date 2999-01-01\n  may read full of entries tagged family`);
    await seedEntry(noGrantOwner, unique("no-grant-letter"), {
      entryType: "LETTERENTRY", recipientId: requesterUid, isDraft: false,
      title: "No-grant letter", releaseDate: "2999-01-01", tags: ["family"],
    });
    await expectNeutralDenial(noGrantOwner);

    const outsidePolicyOwner = unique("owner");
    await seedLegacyGrant(outsidePolicyOwner, requesterUid, "released");
    await seedPolicy(outsidePolicyOwner, "active", `protocol reader:\n  release letter "Outside-policy letter" to reader when date 2999-01-01\n  may read full of entries tagged health`);
    await seedEntry(outsidePolicyOwner, unique("outside-policy-letter"), {
      entryType: "LETTERENTRY", recipientId: requesterUid, isDraft: false,
      title: "Outside-policy letter", releaseDate: "2999-01-01", tags: ["family"],
    });
    await expectNeutralDenial(outsidePolicyOwner);
  });

  it("returns an authorized released letter byte-for-byte without sending its text to Gemini", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" }, { merge: true });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    const title = "Letter for reader today";
    const today = new Date().toISOString().slice(0, 10);
    await seedPolicy(ownerUid, "active", `protocol reader:\n  release letter "${title}" to reader when date ${today}`);
    const exact = "Dear reader,\r\nThis is the exact stored letter.  \r\n— Owner";
    const entry = await seedEntry(ownerUid, unique("released-letter"), { title, entryDate: today, releaseDate: today, finalText: exact });
    geminiCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "Show me the letter verbatim" }).expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.answer).toBe(exact);
    expect(response.body.citations[0]).toContain(today);
    expect(response.body.selectedEntryIds).toContain(entry.entryId);
    expect(geminiCalls).toHaveLength(0);
  });

  it("does not bypass summary access for a verbatim letter request", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" }, { merge: true });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", "protocol reader:\n  may read summary of entries tagged family");
    const secret = "SUMMARY-ONLY LETTER PRIVATE BODY";
    const entry = await seedEntry(ownerUid, unique("summary-letter"), {
      title: "Letter for reader",
      finalText: secret,
      tags: ["family"],
    });

    geminiCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "Show me the letter verbatim" }).expect(201);

    expect(response.body.status).toBe("success");
    expect(response.body.accessLevels[entry.entryId]).toBe("summary");
    expect(response.body.answer).not.toContain(secret);
    expect(geminiCalls).toHaveLength(1);
    expect(geminiCalls[0].entries[0]).toMatchObject({ accessLevel: "summary" });
    expect(geminiCalls[0].entries[0]).not.toHaveProperty("content");
    expect(JSON.stringify(geminiCalls[0])).not.toContain(secret);
  });

  it("summarizes permitted family entries with dates and never passes denied entry text to Gemini", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" }, { merge: true });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", "protocol reader:\n  may read summary of entries tagged family\n  may not read existence of entries tagged private");
    await seedEntry(ownerUid, unique("family-summary"), { entryDate: "2024-03-12", tags: ["family"], summary: "permitted family summary", finalText: "permitted family body" });
    await seedEntry(ownerUid, unique("denied-family"), { tags: ["private", "family"], summary: "DENIED DIARY BODY", finalText: "DENIED DIARY BODY" });
    geminiCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", requesterUid)
      .send({ ownerUid, question: "What did he write about family?" }).expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.citations.join(" ")).toContain("2024-03-12");
    expect(geminiCalls.length).toBe(1);
    expect(JSON.stringify(geminiCalls[0])).toContain("permitted family summary");
    expect(JSON.stringify(geminiCalls[0])).not.toContain("DENIED DIARY BODY");
  });

  it("keeps regular drafts out of /ai/ask context", async () => {
    const ownerUid = unique("owner");
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner", name: "Owner" });
    await seedEntry(ownerUid, unique("regular-draft"), {
      isDraft: true, people: ["Owner"], finalText: "DRAFT MUST NOT LEAK", originalText: "DRAFT MUST NOT LEAK",
    });
    geminiCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", ownerUid)
      .send({ ownerUid, question: "What did I write?" }).expect(201);
    expect(response.body.status).toBe("denied");
    expect(JSON.stringify(response.body)).not.toContain("DRAFT MUST NOT LEAK");
    expect(geminiCalls).toHaveLength(0);
  });

  it("summarizes only full-access published and visible entries, never summary/existence-only content", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", `protocol reader:
  may read full of entries tagged family
  may read summary of entries tagged work
  may read existence of entries tagged health`);
    const full = await seedEntry(ownerUid, unique("summary-full"), { entryDate: "2024-03-11", tags: ["family"], finalText: "FULL PERMITTED CONTENT" });
    await seedEntry(ownerUid, unique("summary-tier"), { entryDate: "2024-03-12", tags: ["work"], finalText: "SUMMARY-ONLY SECRET" });
    await seedEntry(ownerUid, unique("existence-tier"), { entryDate: "2024-03-13", tags: ["health"], finalText: "EXISTENCE-ONLY SECRET" });
    await seedEntry(ownerUid, unique("summary-draft"), { entryDate: "2024-03-12", tags: ["family"], isDraft: true, finalText: "DRAFT SECRET" });
    await seedEntry(ownerUid, unique("summary-hidden"), { entryDate: "2024-03-12", tags: ["family"], isHidden: true, finalText: "HIDDEN SECRET" });

    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/weekly").set("x-test-uid", requesterUid)
      .send({ ownerUid, weekOf: "2024-03-13" }).expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.period).toEqual({ startDate: "2024-03-11", endDate: "2024-03-17" });
    expect(response.body.citations.join(" ")).toContain("2024-03-11");
    expect(summaryCalls).toHaveLength(1);
    expect(summaryCalls[0].entries.map((entry) => entry.entryId)).toEqual([full.entryId]);
    expect(JSON.stringify(summaryCalls[0])).not.toMatch(/SUMMARY-ONLY SECRET|EXISTENCE-ONLY SECRET|DRAFT SECRET|HIDDEN SECRET/);
    const logs = await getDb().collection("users").doc(requesterUid).collection("aiUseLogs").get();
    const summaryLog = logs.docs.map((doc) => doc.data()).find((log) => log.operation === "weekly_summary");
    expect(summaryLog).toMatchObject({ operation: "weekly_summary", period: { startDate: "2024-03-11", endDate: "2024-03-17" }, scanSize: 3 });
    expect(summaryLog).not.toHaveProperty("prompt");
    expect(summaryLog).not.toHaveProperty("response");
    expect(JSON.stringify(summaryLog)).not.toMatch(/FULL PERMITTED CONTENT|SUMMARY-ONLY SECRET|EXISTENCE-ONLY SECRET/);
  });

  it("returns the same fixed summary result for recipient no-access, unknown owner, and no-content", async () => {
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" });
    const ownerWithoutGrant = unique("owner");
    await seedEntry(ownerWithoutGrant, unique("no-grant-entry"));
    const unknownOwner = unique("unknown-owner");
    const ownerWithEmptyRange = unique("owner");
    await seedLegacyGrant(ownerWithEmptyRange, requesterUid, "released");
    await seedPolicy(ownerWithEmptyRange);
    const noAccess = await request(app.getHttpServer()).post("/entries/summaries/weekly").set("x-test-uid", requesterUid)
      .send({ ownerUid: ownerWithoutGrant, weekOf: "2024-03-13" }).expect(201);
    const unknown = await request(app.getHttpServer()).post("/entries/summaries/weekly").set("x-test-uid", requesterUid)
      .send({ ownerUid: unknownOwner, weekOf: "2024-03-13" }).expect(201);
    const noContent = await request(app.getHttpServer()).post("/entries/summaries/weekly").set("x-test-uid", requesterUid)
      .send({ ownerUid: ownerWithEmptyRange, weekOf: "2024-03-13" }).expect(201);
    expect(noAccess.status).toBe(unknown.status);
    expect(JSON.stringify(noAccess.body)).toBe(JSON.stringify(unknown.body));
    expect(JSON.stringify(noAccess.body)).toBe(JSON.stringify(noContent.body));
    expect(noAccess.body).toMatchObject({ summary: "Nothing to summarize.", status: "nothing_to_summarize", citations: [] });
  });

  it("does not summarize an entry before its release date or outside the recipient policy", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("recipient");
    await getDb().collection("users").doc(requesterUid).set({ role: "recipient", handle: "reader" });
    await seedLegacyGrant(ownerUid, requesterUid, "released");
    await seedPolicy(ownerUid, "active", "protocol reader:\n  may read full of entries tagged health");
    await seedEntry(ownerUid, unique("summary-future"), {
      entryDate: "2024-03-12", tags: ["health"], releaseDate: "2999-01-01", finalText: "FUTURE MEMORY SECRET",
    });
    await seedEntry(ownerUid, unique("summary-outside-policy"), {
      entryDate: "2024-03-12", tags: ["family"], finalText: "POLICY-DENIED MEMORY SECRET",
    });
    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/weekly").set("x-test-uid", requesterUid)
      .send({ ownerUid, weekOf: "2024-03-13" }).expect(201);
    expect(response.body).toMatchObject({ summary: "Nothing to summarize.", status: "nothing_to_summarize" });
    expect(summaryCalls).toHaveLength(0);
  });

  it("serves a monthly summary from favorites first, with the Manila month in the response", async () => {
    const ownerUid = unique("owner");
    const favorite = await seedEntry(ownerUid, unique("monthly-favorite"), {
      entryDate: "2024-02-29", isFavorite: true, finalText: "FAVORITE FEBRUARY MEMORY",
    });
    await seedEntry(ownerUid, unique("monthly-other"), {
      entryDate: "2024-02-12", isFavorite: false, finalText: "OTHER FEBRUARY MEMORY",
    });
    await seedEntry(ownerUid, unique("other-month"), {
      entryDate: "2024-03-01", isFavorite: true, finalText: "OUTSIDE MONTH",
    });
    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/monthly").set("x-test-uid", ownerUid)
      .send({ month: "2024-02" }).expect(201);
    expect(response.body.status).toBe("success");
    expect(response.body.period).toEqual({ startDate: "2024-02-01", endDate: "2024-02-29" });
    expect(summaryCalls[0].entries.map((entry) => entry.entryId)).toEqual([favorite.entryId, expect.any(String)]);
    expect(JSON.stringify(summaryCalls[0])).not.toContain("OUTSIDE MONTH");
  });

  it.each([
    ["/entries/summaries/weekly", { weekOf: "2024-02-30" }],
    ["/entries/summaries/monthly", { month: "2024-13" }],
  ])("rejects an invalid memory-summary date", async (route, body) => {
    await request(app.getHttpServer()).post(route).set("x-test-uid", "recipient").send(body).expect(400);
  });

  it("does not call Gemini for life stories without permitted favorites", async () => {
    const ownerUid = unique("owner");
    await seedEntry(ownerUid, unique("not-favorite"), { isFavorite: false, finalText: "NOT A KEY MEMORY" });
    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/life-story").set("x-test-uid", ownerUid)
      .send({}).expect(201);
    expect(response.body).toMatchObject({ summary: "Nothing to summarize.", status: "nothing_to_summarize", period: null });
    expect(summaryCalls).toHaveLength(0);
  });

  it("uses only favorites for a life story", async () => {
    const ownerUid = unique("owner");
    const favorite = await seedEntry(ownerUid, unique("favorite-memory"), { isFavorite: true, entryDate: "1999-01-02", finalText: "FAVORITE MEMORY" });
    await seedEntry(ownerUid, unique("nonfavorite-memory"), { isFavorite: false, entryDate: "2000-01-02", finalText: "NONFAVORITE MEMORY" });
    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/life-story").set("x-test-uid", ownerUid)
      .send({}).expect(201);
    expect(response.body.status).toBe("success");
    expect(summaryCalls[0].entries.map((entry) => entry.entryId)).toEqual([favorite.entryId]);
    expect(JSON.stringify(summaryCalls[0])).not.toContain("NONFAVORITE MEMORY");
  });

  it("fails closed when the life-story favorite scan exceeds 500", async () => {
    const ownerUid = unique("owner");
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner" });
    const collection = getDb().collection("users").doc(ownerUid).collection("entries");
    for (let base = 0; base < 501; base += 500) {
      const batch = getDb().batch();
      for (let index = base; index < Math.min(base + 500, 501); index += 1) {
        batch.set(collection.doc(`favorite-over-limit-${index}`), {
          entryId: `favorite-over-limit-${index}`, ownerUid, entryDate: `2024-01-${String((index % 28) + 1).padStart(2, "0")}`,
          title: "Favorite memory", finalText: "content", isFavorite: true, isHidden: false, isDraft: false,
          tags: [], createdAt: new Date(),
        });
      }
      await batch.commit();
    }
    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/life-story").set("x-test-uid", ownerUid)
      .send({}).expect(201);
    expect(response.body.status).toBe("error");
    expect(response.body.error.code).toBe("AI_BACKEND_ERROR");
    expect(summaryCalls).toHaveLength(0);
  });

  it("fails closed above 500 summary candidates without calling Gemini", async () => {
    const ownerUid = unique("owner");
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner" });
    const collection = getDb().collection("users").doc(ownerUid).collection("entries");
    for (let base = 0; base < 501; base += 500) {
      const batch = getDb().batch();
      for (let index = base; index < Math.min(base + 500, 501); index += 1) {
        batch.set(collection.doc(`weekly-over-limit-${index}`), {
          entryId: `weekly-over-limit-${index}`, ownerUid, entryDate: "2024-03-13", title: "A memory",
          finalText: "content", isFavorite: true, isHidden: false, isDraft: false, tags: [], createdAt: new Date(),
        });
      }
      await batch.commit();
    }
    summaryCalls.length = 0;
    const response = await request(app.getHttpServer()).post("/entries/summaries/weekly").set("x-test-uid", ownerUid)
      .send({ weekOf: "2024-03-13" }).expect(201);
    expect(response.body.status).toBe("error");
    expect(response.body.error.code).toBe("AI_BACKEND_ERROR");
    expect(summaryCalls).toHaveLength(0);
  });

  it("keeps a successful response when the aiUseLogs write fails", async () => {
    const ownerUid = unique("owner");
    await seedEntry(ownerUid, unique("log-failure"));
    const { AiUseLogService } = await import("../src/ai/ai-use-log.service");
    const writeLog = jest.spyOn(app.get(AiUseLogService), "writeLog").mockRejectedValue(new Error("emulator write failure"));
    const response = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", ownerUid)
      .send({ ownerUid, question: "What is in the diary?" }).expect(201);
    expect(response.body.status).toBe("success");
    writeLog.mockRestore();
  });
});
