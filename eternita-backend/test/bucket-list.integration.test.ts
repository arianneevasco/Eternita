import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { HttpExceptionFilter } from "../src/common/http-exception.filter";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("bucket list HTTP integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;
  let DeathVerificationService: typeof import("../src/legacy/death-verification.service").DeathVerificationService;
  const originalConfirmationDelay = process.env.DEATH_REPORT_CONFIRMATION_DELAY_MINUTES;
  const originalPollInterval = process.env.DEATH_REPORT_POLL_INTERVAL_MS;

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  async function seedProfile(uid: string, role: "owner" | "recipient" = "owner") {
    await getDb().collection("users").doc(uid).set({
      uid,
      role,
      deceased: false,
      ...(role === "owner" ? { lastSeq: 0, lastHash: "GENESIS" } : {}),
    });
  }

  async function createItem(ownerUid: string, title: string) {
    return request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", ownerUid)
      .send({ title })
      .expect(201);
  }

  beforeAll(async () => {
    process.env.DEATH_REPORT_CONFIRMATION_DELAY_MINUTES = "0.01";
    process.env.DEATH_REPORT_POLL_INTERVAL_MS = "60000";

    jest.unstable_mockModule("../src/auth/auth.guard", () => ({
      AuthGuard: class TestAuthGuard {
        canActivate(context: any) {
          const req = context.switchToHttp().getRequest();
          const uid = req.headers["x-test-uid"];
          if (typeof uid !== "string" || !uid) throw new UnauthorizedException();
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
    const { DeathVerificationService: DeathVerificationServiceClass } = await import("../src/legacy/death-verification.service");
    getDb = configModule.getDb;
    DeathVerificationService = DeathVerificationServiceClass;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DeathVerificationService)
      .useFactory({ factory: () => new DeathVerificationService(getDb()) })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (originalConfirmationDelay === undefined) delete process.env.DEATH_REPORT_CONFIRMATION_DELAY_MINUTES;
    else process.env.DEATH_REPORT_CONFIRMATION_DELAY_MINUTES = originalConfirmationDelay;
    if (originalPollInterval === undefined) delete process.env.DEATH_REPORT_POLL_INTERVAL_MS;
    else process.env.DEATH_REPORT_POLL_INTERVAL_MS = originalPollInterval;
  });

  it("creates, lists, filters, updates, and deletes the owner's items", async () => {
    const ownerUid = unique("owner");
    await seedProfile(ownerUid);

    const first = await createItem(ownerUid, "Visit Japan");
    const second = await request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", ownerUid)
      .send({ title: "Learn pottery", notes: "Find a local class" })
      .expect(201);

    expect(first.body).toMatchObject({
      ownerId: ownerUid,
      title: "Visit Japan",
      status: "open",
      completedAt: null,
    });
    expect(first.body).toHaveProperty("id");
    expect(first.body).toHaveProperty("createdAt");
    expect(first.body).toHaveProperty("updatedAt");
    expect(second.body.notes).toBe("Find a local class");

    const allItems = await request(app.getHttpServer())
      .get("/bucket-list")
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(allItems.body.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([first.body.id, second.body.id]),
    );

    const openItems = await request(app.getHttpServer())
      .get("/bucket-list")
      .query({ status: "open" })
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(openItems.body).toHaveLength(2);

    await request(app.getHttpServer())
      .patch(`/bucket-list/${first.body.id}`)
      .set("x-test-uid", ownerUid)
      .send({ title: "Travel to Japan", notes: "Plan for spring" })
      .expect(200)
      .then(({ body }) => expect(body).toMatchObject({ title: "Travel to Japan", notes: "Plan for spring" }));

    await request(app.getHttpServer())
      .delete(`/bucket-list/${second.body.id}`)
      .set("x-test-uid", ownerUid)
      .expect(200, { id: second.body.id, deleted: true });

    const remaining = await request(app.getHttpServer())
      .get("/bucket-list")
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(remaining.body.map((item: { id: string }) => item.id)).toEqual([first.body.id]);
  });

  it("shares the bucket list only with a linked recipient after owner approval", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("owner");
    const recipientUid = unique("recipient");
    const otherRecipientUid = unique("recipient");
    await seedProfile(ownerUid);
    await seedProfile(otherOwnerUid);
    await seedProfile(recipientUid, "recipient");
    await seedProfile(otherRecipientUid, "recipient");
    await getDb().collection("users").doc(recipientUid).update({ ownerUid });
    await getDb().collection("users").doc(otherRecipientUid).update({
      ownerUid: otherOwnerUid,
      canViewBucketList: true,
    });

    const item = await createItem(ownerUid, "Visit Kyoto");
    const privateList = await request(app.getHttpServer())
      .get(`/bucket-list/shared/${ownerUid}`)
      .set("x-test-uid", recipientUid)
      .expect(200);
    expect(privateList.body).toEqual({ accessGranted: false, items: [] });

    await request(app.getHttpServer())
      .patch(`/people/${recipientUid}/bucket-list-access`)
      .set("x-test-uid", ownerUid)
      .send({ enabled: true })
      .expect(200, { uid: recipientUid, canViewBucketList: true });

    const people = await request(app.getHttpServer())
      .get("/people")
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(people.body.people).toEqual(expect.arrayContaining([
      expect.objectContaining({ uid: recipientUid, canViewBucketList: true }),
    ]));

    const sharedList = await request(app.getHttpServer())
      .get(`/bucket-list/shared/${ownerUid}`)
      .set("x-test-uid", recipientUid)
      .expect(200);
    expect(sharedList.body).toMatchObject({
      accessGranted: true,
      items: [expect.objectContaining({ id: item.body.id, title: "Visit Kyoto" })],
    });

    await request(app.getHttpServer())
      .patch(`/bucket-list/${item.body.id}`)
      .set("x-test-uid", recipientUid)
      .send({ title: "Change this item" })
      .expect(403);

    const mismatchedOwner = await request(app.getHttpServer())
      .get(`/bucket-list/shared/${ownerUid}`)
      .set("x-test-uid", otherRecipientUid)
      .expect(200);
    expect(mismatchedOwner.body).toEqual({ accessGranted: false, items: [] });

    await request(app.getHttpServer())
      .patch(`/people/${recipientUid}/bucket-list-access`)
      .set("x-test-uid", ownerUid)
      .send({ enabled: false })
      .expect(200, { uid: recipientUid, canViewBucketList: false });

    const revokedList = await request(app.getHttpServer())
      .get(`/bucket-list/shared/${ownerUid}`)
      .set("x-test-uid", recipientUid)
      .expect(200);
    expect(revokedList.body).toEqual({ accessGranted: false, items: [] });
  });

  it("sets completedAt when marked done and clears it when reopened", async () => {
    const ownerUid = unique("owner");
    await seedProfile(ownerUid);
    const item = await createItem(ownerUid, "Run a marathon");

    const completed = await request(app.getHttpServer())
      .patch(`/bucket-list/${item.body.id}`)
      .set("x-test-uid", ownerUid)
      .send({ status: "done" })
      .expect(200);
    expect(completed.body.status).toBe("done");
    expect(completed.body.completedAt).toEqual(expect.any(String));

    const reopened = await request(app.getHttpServer())
      .patch(`/bucket-list/${item.body.id}`)
      .set("x-test-uid", ownerUid)
      .send({ status: "open" })
      .expect(200);
    expect(reopened.body.status).toBe("open");
    expect(reopened.body.completedAt).toBeNull();
  });

  it("returns identical not-found responses for another owner's ID and a nonexistent ID", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("owner");
    await seedProfile(ownerUid);
    await seedProfile(otherOwnerUid);
    const otherOwnerItem = await createItem(otherOwnerUid, "Private item");
    const missingId = unique("missing");

    const updateForeign = await request(app.getHttpServer())
      .patch(`/bucket-list/${otherOwnerItem.body.id}`)
      .set("x-test-uid", ownerUid)
      .send({ title: "Changed" });
    const updateMissing = await request(app.getHttpServer())
      .patch(`/bucket-list/${missingId}`)
      .set("x-test-uid", ownerUid)
      .send({ title: "Changed" });
    expect(updateForeign.status).toBe(404);
    expect(updateForeign.body).toEqual(updateMissing.body);

    const deleteForeign = await request(app.getHttpServer())
      .delete(`/bucket-list/${otherOwnerItem.body.id}`)
      .set("x-test-uid", ownerUid);
    const deleteMissing = await request(app.getHttpServer())
      .delete(`/bucket-list/${missingId}`)
      .set("x-test-uid", ownerUid);
    expect(deleteForeign.status).toBe(404);
    expect(deleteForeign.body).toEqual(deleteMissing.body);
  });

  it("rejects unauthenticated requests and users with a non-owner role", async () => {
    const recipientUid = unique("recipient");
    await seedProfile(recipientUid, "recipient");

    await request(app.getHttpServer()).get("/bucket-list").expect(401);
    await request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", recipientUid)
      .send({ title: "Not allowed" })
      .expect(403);
  });

  it("rejects empty, over-length, and unknown create fields", async () => {
    const ownerUid = unique("owner");
    await seedProfile(ownerUid);

    await request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", ownerUid)
      .send({ title: "   " })
      .expect(400);
    await request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", ownerUid)
      .send({ title: "x".repeat(201) })
      .expect(400);
    await request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", ownerUid)
      .send({ title: "Valid title", unexpected: true })
      .expect(400);
  });

  it("refuses create, update, and delete after death confirmation while allowing list", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    await seedProfile(ownerUid);
    await seedProfile(recipientUid, "recipient");
    const item = await createItem(ownerUid, "See the northern lights");
    const grantReference = getDb().collection("users").doc(ownerUid).collection("legacyRequests").doc();
    await grantReference.set({
      requestId: grantReference.id,
      ownerUid,
      requesterUid: recipientUid,
      status: "active",
      canReportDeath: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await request(app.getHttpServer())
      .post("/legacy/death-reports")
      .set("x-test-uid", recipientUid)
      .send({ ownerUid })
      .expect(201);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await app.get(DeathVerificationService).confirmDueReports();
    expect((await getDb().collection("users").doc(ownerUid).get()).data()?.deceased).toBe(true);

    await request(app.getHttpServer())
      .post("/bucket-list")
      .set("x-test-uid", ownerUid)
      .send({ title: "New item" })
      .expect(409);
    await request(app.getHttpServer())
      .patch(`/bucket-list/${item.body.id}`)
      .set("x-test-uid", ownerUid)
      .send({ title: "Updated item" })
      .expect(409);
    await request(app.getHttpServer())
      .delete(`/bucket-list/${item.body.id}`)
      .set("x-test-uid", ownerUid)
      .expect(409);

    const list = await request(app.getHttpServer())
      .get("/bucket-list")
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ id: item.body.id, title: "See the northern lights" });
  });
});
