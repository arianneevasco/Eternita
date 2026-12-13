import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("legacy lifecycle HTTP integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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
            if (!(await ref.get()).exists) await ref.set({ uid, role: uid.startsWith("owner") ? "owner" : "recipient", ...(uid.startsWith("owner") ? { lastSeq: 0, lastHash: "GENESIS" } : {}) });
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
    const config = await import("../src/config/firebase");
    const { LegacyService } = await import("../src/legacy/legacy.service");
    const { GeminiService } = await import("../src/ai/gemini.service");
    getDb = config.getDb;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LegacyService)
      .useFactory({ factory: () => new LegacyService(getDb()) })
      .overrideProvider(GeminiService)
      .useValue({
        getQuestionModelName: () => "test-model",
        answerQuestion: async () => ({ answer: "test", modelName: "test-model" }),
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.listen(0);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  function createRequest(ownerUid: string, requesterUid: string) {
    return request(app.getHttpServer())
      .post("/legacy/request")
      .set("x-test-uid", requesterUid)
      .send({ ownerUid });
  }

  async function storedRequest(ownerUid: string, requestId: string) {
    return getDb()
      .collection("users")
      .doc(ownerUid)
      .collection("legacyRequests")
      .doc(requestId)
      .get();
  }

  it("creates, approves, activates, and revokes a request over HTTP", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("requester");
    const created = await createRequest(ownerUid, requesterUid).expect(201);
    expect(created.body).toMatchObject({ status: "pending", decision: null });

    const approved = await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/approve`)
      .set("x-test-uid", ownerUid)
      .expect(201);
    expect(approved.body.status).toBe("approved");

    const activated = await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/activate`)
      .set("x-test-uid", ownerUid)
      .expect(201);
    expect(activated.body.status).toBe("preauthorized");

    // Simulate a record persisted by the old lifecycle, which granted access
    // before the death trigger. It must now appear dormant while owner is alive.
    await (await storedRequest(ownerUid, created.body.requestId).then((snapshot) => snapshot.ref)).update({ status: "active" });
    const status = await request(app.getHttpServer())
      .get(`/legacy/status/${ownerUid}`)
      .set("x-test-uid", requesterUid)
      .expect(200);
    expect(status.body.status).toBe("preauthorized");

    const revoked = await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/revoke`)
      .set("x-test-uid", ownerUid)
      .expect(201);
    expect(revoked.body.status).toBe("revoked");

    expect((await storedRequest(ownerUid, created.body.requestId)).data()).toMatchObject({
      ownerUid,
      requesterUid,
      status: "revoked",
      decision: "approved",
      decisionByUid: ownerUid,
    });
  });

  it("allows the owner to deny a pending request", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("requester");
    const created = await createRequest(ownerUid, requesterUid).expect(201);

    const denied = await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/deny`)
      .set("x-test-uid", ownerUid)
      .expect(201);

    expect(denied.body.status).toBe("denied");
    expect(denied.body.decision).toBe("denied");
  });

  it("allows the requester to cancel a pending request", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("requester");
    const created = await createRequest(ownerUid, requesterUid).expect(201);

    const cancelled = await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/cancel`)
      .set("x-test-uid", requesterUid)
      .expect(201);

    expect(cancelled.body.status).toBe("cancelled");
  });

  it("rejects invalid transitions with conflict responses", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("requester");
    const created = await createRequest(ownerUid, requesterUid).expect(201);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/activate`)
      .set("x-test-uid", ownerUid)
      .expect(409);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/approve`)
      .set("x-test-uid", ownerUid)
      .expect(201);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/cancel`)
      .set("x-test-uid", requesterUid)
      .expect(409);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/approve`)
      .set("x-test-uid", ownerUid)
      .expect(409);
  });

  it("rejects unauthenticated and unauthorized lifecycle actors", async () => {
    const ownerUid = unique("owner");
    const requesterUid = unique("requester");
    const intruderUid = unique("intruder");
    const created = await createRequest(ownerUid, requesterUid).expect(201);

    await request(app.getHttpServer())
      .post("/legacy/request")
      .send({ ownerUid })
      .expect(401);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/approve`)
      .set("x-test-uid", requesterUid)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/deny`)
      .set("x-test-uid", intruderUid)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/legacy/requests/${created.body.requestId}/cancel`)
      .set("x-test-uid", ownerUid)
      .expect(403);
  });

  it("publishes and policy-checks a multi-recipient Letter of Wishes with disclaimer acknowledgement", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    const secondRecipientUid = unique("recipient");
    const accessRequest = await createRequest(ownerUid, recipientUid).expect(201);
    await getDb().collection("users").doc(recipientUid).set({ handle: "recipient_letter" }, { merge: true });
    await request(app.getHttpServer()).post(`/legacy/requests/${accessRequest.body.requestId}/approve`).set("x-test-uid", ownerUid).expect(201);
    await request(app.getHttpServer()).post(`/legacy/requests/${accessRequest.body.requestId}/activate`).set("x-test-uid", ownerUid).expect(201);

    const policy = await request(app.getHttpServer()).post("/policies").set("x-test-uid", ownerUid).send({
      policyText: "protocol recipient_letter:\n  may read full of entries tagged family\n  release letter Family note to recipient_letter when date 2000-01-01",
    }).expect(201);
    await request(app.getHttpServer()).post(`/policies/${policy.body.policyId}/freeze`)
      .set("x-test-uid", ownerUid).expect(201);

    const created = await request(app.getHttpServer()).post("/legacy/items/letters-of-wishes").set("x-test-uid", ownerUid).send({
      title: "Family note", content: "Verbatim wishes", releaseDate: "2000-01-01",
      recipientIds: [recipientUid, secondRecipientUid], tags: ["family"], people: [],
    }).expect(201);
    expect(created.body.disclaimer).toContain("It is not a will");
    expect(created.body.disclaimerVersion).toBe("v1");

    const draftRead = await request(app.getHttpServer()).get(`/legacy/items/letters-of-wishes/${created.body.itemId}?ownerUid=${ownerUid}`)
      .set("x-test-uid", recipientUid).expect(200);
    expect(draftRead.body.accessGranted).toBe(false);

    await request(app.getHttpServer()).post(`/legacy/items/letters-of-wishes/${created.body.itemId}/publish`)
      .set("x-test-uid", ownerUid).send({}).expect(400);
    const published = await request(app.getHttpServer()).post(`/legacy/items/letters-of-wishes/${created.body.itemId}/publish`)
      .set("x-test-uid", ownerUid).send({ acknowledged: true, disclaimerVersion: "v1" }).expect(201);
    expect(published.body.disclaimerVersion).toBe("v1");
    expect(published.body.acknowledgedAt).toBeDefined();

    await getDb().collection("users").doc(ownerUid).update({ deceased: true });
    await getDb().collection("users").doc(ownerUid).collection("legacyRequests")
      .doc(accessRequest.body.requestId).update({ status: "released" });
    const recipientRead = await request(app.getHttpServer()).get(`/legacy/items/letters-of-wishes/${created.body.itemId}?ownerUid=${ownerUid}`)
      .set("x-test-uid", recipientUid).expect(200);
    expect(recipientRead.body).toMatchObject({ accessGranted: true, title: "Family note", content: "Verbatim wishes", disclaimerVersion: "v1" });

    const duplicate = await request(app.getHttpServer()).post("/legacy/items/letters-of-wishes").set("x-test-uid", ownerUid).send({
      title: "Family note", content: "duplicate", releaseDate: "2000-01-01", recipientIds: [recipientUid], tags: ["family"], people: [],
    }).expect(409);
    expect(duplicate.body.code).toBe("DUPLICATE_LETTER_TITLE_RECIPIENT");

    await request(app.getHttpServer()).post(`/legacy/requests/${accessRequest.body.requestId}/revoke`).set("x-test-uid", ownerUid).expect(201);
    const revokedRead = await request(app.getHttpServer()).get(`/legacy/items/letters-of-wishes/${created.body.itemId}?ownerUid=${ownerUid}`)
      .set("x-test-uid", recipientUid).expect(200);
    expect(revokedRead.body.accessGranted).toBe(false);

    const events = await getDb().collection("users").doc(ownerUid).collection("activity").get();
    expect(events.docs.map((document) => document.data().action)).toEqual(expect.arrayContaining(["letterOfWishesCreated", "letterOfWishesPublished"]));
    expect(events.docs.every((document) => !("content" in document.data()))).toBe(true);
  });

  it("keeps Final Wishes sealed until death confirmation, grant release, and frozen-policy approval", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    const accessRequest = await createRequest(ownerUid, recipientUid).expect(201);
    await getDb().collection("users").doc(recipientUid).set({ handle: "final_recipient" }, { merge: true });
    await request(app.getHttpServer()).post(`/legacy/requests/${accessRequest.body.requestId}/approve`).set("x-test-uid", ownerUid).expect(201);
    await request(app.getHttpServer()).post(`/legacy/requests/${accessRequest.body.requestId}/activate`).set("x-test-uid", ownerUid).expect(201);

    const policy = await request(app.getHttpServer()).post("/policies").set("x-test-uid", ownerUid).send({
      policyText: "protocol final_recipient:\n  may read full of entries tagged family",
    }).expect(201);
    const created = await request(app.getHttpServer()).post("/legacy/items/final-wishes").set("x-test-uid", ownerUid).send({
      title: "For my family", content: "A private message", recipientIds: [recipientUid], tags: ["family"], people: [],
    }).expect(201);
    expect(created.body).toMatchObject({ itemType: "FINALWISHES", releaseDate: null, isDraft: true });

    await request(app.getHttpServer()).post(`/legacy/items/final-wishes/${created.body.itemId}/publish`)
      .set("x-test-uid", ownerUid).send({ acknowledged: true, disclaimerVersion: "v1" }).expect(201);
    const beforeTrigger = await request(app.getHttpServer())
      .get(`/legacy/items/final-wishes/${created.body.itemId}?ownerUid=${ownerUid}`)
      .set("x-test-uid", recipientUid).expect(200);
    expect(beforeTrigger.body.accessGranted).toBe(false);

    await getDb().collection("users").doc(ownerUid).update({ deceased: true });
    await getDb().collection("users").doc(ownerUid).collection("legacyRequests").doc(accessRequest.body.requestId)
      .update({ status: "released" });
    await getDb().collection("users").doc(ownerUid).collection("policies").doc(policy.body.policyId)
      .update({ status: "frozen", frozenAt: new Date() });

    const afterTrigger = await request(app.getHttpServer())
      .get(`/legacy/items/final-wishes/${created.body.itemId}?ownerUid=${ownerUid}`)
      .set("x-test-uid", recipientUid).expect(200);
    expect(afterTrigger.body).toMatchObject({
      accessGranted: true,
      itemType: "FINALWISHES",
      title: "For my family",
      content: "A private message",
    });

    const unlinkedRecipient = unique("recipient");
    const denied = await request(app.getHttpServer())
      .get(`/legacy/items/final-wishes/${created.body.itemId}?ownerUid=${ownerUid}`)
      .set("x-test-uid", unlinkedRecipient).expect(200);
    expect(denied.body.accessGranted).toBe(false);
  });
});
