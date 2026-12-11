import { BadRequestException, UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("profile and journal HTTP integration", () => {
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
          const { getDb } = await import("../src/config/firebase");
          const ref = getDb().collection("users").doc(uid);
          if (!(await ref.get()).exists) await ref.set({ uid, role: uid.startsWith("owner") ? "owner" : "recipient", ...(uid.startsWith("owner") ? { lastSeq: 0, lastHash: "GENESIS" } : {}) });
          req.uid = uid;
          return true;
        }
      },
    }));
    jest.unstable_mockModule("../src/auth/firebase-auth.service", () => ({
      FirebaseAuthService: class TestFirebaseAuthService {},
    }));

    const { AppModule } = await import("../src/app.module");
    getDb = (await import("../src/config/firebase")).getDb;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => new BadRequestException({
        message: "Invalid request data",
        errors: Object.fromEntries(errors.map((error: any) => [error.property, Object.values(error.constraints ?? {})])),
      }),
    }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it("updates only allowed owner profile fields and returns the GET profile shape", async () => {
    const uid = unique("owner");
    await getDb().collection("users").doc(uid).set({
      role: "owner",
      lastSeq: 0,
      lastHash: "GENESIS",
      name: "Old Name",
      handle: "owner_handle",
      email: "private@example.com",
      settings: { reminderTime: "20:00", autoLockMinutes: 5, darkMode: true },
    });

    const updated = await request(app.getHttpServer())
      .patch("/auth/me")
      .set("x-test-uid", uid)
      .send({ displayName: "  New Name ", reminderTime: "07:30", autoLockMinutes: 15 })
      .expect(200);

    expect(updated.body).toEqual({
      uid,
      role: "owner",
      name: "New Name",
      handle: "owner_handle",
      settings: { reminderTime: "07:30", autoLockMinutes: 15, darkMode: true },
    });
    const profile = await request(app.getHttpServer()).get("/auth/me").set("x-test-uid", uid).expect(200);
    expect(profile.body).toMatchObject({ deceased: false, deathConfirmedAt: null });
    const stored = (await getDb().collection("users").doc(uid).get()).data();
    expect(stored?.email).toBe("private@example.com");
    expect(stored?.role).toBe("owner");
    expect(stored?.settings).toMatchObject({ darkMode: true, reminderTime: "07:30", autoLockMinutes: 15 });
    const events = (await getDb().collection("users").doc(uid).collection("activity").get()).docs.map((doc) => doc.data());
    expect(events.map((event) => event.action).sort()).toEqual(["profileUpdated", "securitySettingsChanged"]);
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "profileUpdated", details: { changedFields: ["displayName", "reminderTime", "autoLockMinutes"] } }),
      expect.objectContaining({ action: "securitySettingsChanged", details: { changedFields: ["autoLockMinutes"] } }),
    ]));
    expect(JSON.stringify(events)).not.toMatch(/private@example\.com|New Name|07:30|password|token/);
    await request(app.getHttpServer()).get("/auth/me").set("x-test-uid", uid).expect(200);
    expect((await getDb().collection("users").doc(uid).collection("activity").get()).size).toBe(2);
  });

  it("records one session-start event per client session and leaves ordinary requests unlogged", async () => {
    const uid = unique("owner");
    await getDb().collection("users").doc(uid).set({ role: "owner", settings: {} });
    const sessionId = "d9428888-122b-4b27-9c5b-cc3cb1be0f2a";
    const first = await request(app.getHttpServer()).post("/auth/session-started")
      .set("x-test-uid", uid).send({ sessionId }).expect(201);
    const duplicate = await request(app.getHttpServer()).post("/auth/session-started")
      .set("x-test-uid", uid).send({ sessionId }).expect(201);
    expect(first.body).toEqual({ recorded: true });
    expect(duplicate.body).toEqual({ recorded: false });
    await request(app.getHttpServer()).get("/auth/me").set("x-test-uid", uid).expect(200);
    const events = (await getDb().collection("users").doc(uid).collection("activity").get()).docs.map((doc) => doc.data());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "sessionStarted", actorUid: uid, details: { sessionIdHash: expect.any(String) } });
    expect(JSON.stringify(events)).not.toContain(sessionId);
  });

  it("fails safely when the session activity transaction cannot be written", async () => {
    const uid = unique("owner");
    await getDb().collection("users").doc(uid).set({ role: "owner", settings: {} });
    const db = getDb() as any;
    const runTransaction = db.runTransaction;
    db.runTransaction = async () => { throw new Error("injected activity write failure"); };
    try {
      const result = await request(app.getHttpServer()).post("/auth/session-started")
        .set("x-test-uid", uid).send({ sessionId: "a7b561f5-2bb8-4b76-940f-a7144fa23e3a" }).expect(201);
      expect(result.body).toEqual({ recorded: false });
    } finally {
      db.runTransaction = runTransaction;
    }
    expect((await getDb().collection("users").doc(uid).collection("activity").get()).size).toBe(0);
  });

  it("validates profile updates and prevents immutable or recipient profile changes", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    await getDb().collection("users").doc(ownerUid).set({ role: "owner", name: "Owner", handle: "owner", lastSeq: 0, lastHash: "GENESIS" });
    await getDb().collection("users").doc(recipientUid).set({ role: "recipient", name: "Recipient", handle: "recipient" });

    await request(app.getHttpServer())
      .patch("/auth/me")
      .set("x-test-uid", ownerUid)
      .send({ reminderTime: "25:61" })
      .expect(400);
    await request(app.getHttpServer())
      .patch("/auth/me")
      .set("x-test-uid", ownerUid)
      .send({ role: "recipient" })
      .expect(400);
    await request(app.getHttpServer())
      .patch("/auth/me")
      .set("x-test-uid", recipientUid)
      .send({ displayName: "Changed" })
      .expect(403);
  });

  it("returns the linked owner UID in a recipient's profile", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    await getDb().collection("users").doc(recipientUid).set({
      role: "recipient",
      ownerUid,
      name: "Recipient",
      handle: "recipient",
      settings: {},
    });

    const profile = await request(app.getHttpServer())
      .get("/auth/me")
      .set("x-test-uid", recipientUid)
      .expect(200);

    expect(profile.body).toMatchObject({
      uid: recipientUid,
      role: "recipient",
      ownerUid,
    });
  });

  it("lists only visible owner journals and filters entries without changing newest-first order", async () => {
    const uid = unique("owner");
    const otherUid = unique("owner");
    const entries = getDb().collection("users").doc(uid).collection("entries");
    const now = Date.now();
    await Promise.all([
      entries.doc("personal-old").set({ entryId: "personal-old", journal: "Personal", isHidden: false, createdAt: new Date(now - 1000) }),
      entries.doc("family").set({ entryId: "family", journal: "Family", isHidden: false, createdAt: new Date(now) }),
      entries.doc("hidden").set({ entryId: "hidden", journal: "HiddenJournal", isHidden: true, createdAt: new Date(now + 1000) }),
      getDb().collection("users").doc(otherUid).collection("entries").doc("other").set({ entryId: "other", journal: "Other", isHidden: false, createdAt: new Date(now + 2000) }),
    ]);

    const journals = await request(app.getHttpServer())
      .get("/entries/journals")
      .set("x-test-uid", uid)
      .expect(200);
    expect(journals.body).toEqual({ journals: ["Family", "Personal"] });

    const all = await request(app.getHttpServer())
      .get("/entries")
      .set("x-test-uid", uid)
      .expect(200);
    expect(all.body.map((entry: any) => entry.entryId)).toEqual(["family", "personal-old"]);

    const filtered = await request(app.getHttpServer())
      .get("/entries")
      .query({ journal: "Personal" })
      .set("x-test-uid", uid)
      .expect(200);
    expect(filtered.body.map((entry: any) => entry.entryId)).toEqual(["personal-old"]);

    await request(app.getHttpServer())
      .get("/entries")
      .query({ journal: "" })
      .set("x-test-uid", uid)
      .expect(400);
  });

  it("lists only the authenticated owner's activity with stable cursor pagination", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("owner");
    const activity = getDb().collection("users").doc(ownerUid).collection("activity");
    const otherActivity = getDb().collection("users").doc(otherOwnerUid).collection("activity");
    const base = Date.now();
    await Promise.all([
      activity.doc("old").set({ action: "registerOwner", at: new Date(base - 2_000) }),
      activity.doc("middle").set({ activityId: "middle", action: "deathReportSubmitted", createdAt: new Date(base - 1_000), reportId: "report-1" }),
      activity.doc("new").set({ activityId: "new", action: "deathReportConfirmed", createdAt: new Date(base) }),
      otherActivity.doc("private").set({ action: "privateAction", createdAt: new Date(base + 1_000) }),
    ]);

    const firstPage = await request(app.getHttpServer())
      .get("/activity")
      .query({ limit: 2 })
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(firstPage.body.items.map((item: any) => item.activityId)).toEqual(["new", "middle"]);
    expect(firstPage.body.items[1]).toMatchObject({ action: "deathReportSubmitted", details: { reportId: "report-1" } });
    expect(firstPage.body.nextCursor).toBe("middle");

    const secondPage = await request(app.getHttpServer())
      .get("/activity")
      .query({ limit: 2, cursor: firstPage.body.nextCursor })
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(secondPage.body.items.map((item: any) => item.activityId)).toEqual(["old"]);
    expect(secondPage.body.nextCursor).toBeNull();

    const filtered = await request(app.getHttpServer())
      .get("/activity")
      .query({ action: "registerOwner" })
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(filtered.body.items.map((item: any) => item.action)).toEqual(["registerOwner"]);
    expect(JSON.stringify(firstPage.body)).not.toContain("privateAction");

    await request(app.getHttpServer())
      .get("/activity")
      .set("x-test-uid", unique("recipient"))
      .expect(403);
    await request(app.getHttpServer())
      .get("/activity")
      .query({ limit: 0 })
      .set("x-test-uid", ownerUid)
      .expect(400);
  });

  it("returns only visible owner moods grouped newest-first by entry date", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("owner");
    const entries = getDb().collection("users").doc(ownerUid).collection("entries");
    const otherEntries = getDb().collection("users").doc(otherOwnerUid).collection("entries");
    await Promise.all([
      entries.doc("mood-today").set({ entryId: "mood-today", entryDate: "2026-11-29", entryTime: "20:30", mood: 5, journal: "Personal", isHidden: false, createdAt: new Date("2026-11-29T20:30:00.000Z"), originalText: "private text" }),
      entries.doc("mood-yesterday").set({ entryId: "mood-yesterday", entryDate: "2026-11-28", entryTime: "10:00", mood: 2, journal: "Family", isHidden: false, createdAt: new Date("2026-11-28T10:00:00.000Z") }),
      entries.doc("mood-hidden").set({ entryId: "mood-hidden", entryDate: "2026-11-30", mood: 1, journal: "Personal", isHidden: true, createdAt: new Date("2026-11-30T10:00:00.000Z") }),
      otherEntries.doc("other-mood").set({ entryId: "other-mood", entryDate: "2026-11-30", mood: 4, journal: "Personal", isHidden: false, createdAt: new Date("2026-11-30T10:00:00.000Z") }),
    ]);

    const response = await request(app.getHttpServer())
      .get("/entries/mood-calendar")
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(response.body).toEqual({
      days: [
        { date: "2026-11-29", entries: [{ entryId: "mood-today", mood: 5, journal: "Personal", entryTime: "20:30", createdAt: "2026-11-29T20:30:00.000Z" }] },
        { date: "2026-11-28", entries: [{ entryId: "mood-yesterday", mood: 2, journal: "Family", entryTime: "10:00", createdAt: "2026-11-28T10:00:00.000Z" }] },
      ],
      totalEntries: 2,
    });
    expect(JSON.stringify(response.body)).not.toContain("private text");

    const filtered = await request(app.getHttpServer())
      .get("/entries/mood-calendar")
      .query({ startDate: "2026-11-29", endDate: "2026-11-30", journal: "Personal" })
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(filtered.body.days.map((day: any) => day.date)).toEqual(["2026-11-29"]);

    await request(app.getHttpServer())
      .get("/entries/mood-calendar")
      .query({ startDate: "2026-02-30" })
      .set("x-test-uid", ownerUid)
      .expect(400);
    await request(app.getHttpServer())
      .get("/entries/mood-calendar")
      .query({ startDate: "2026-12-01", endDate: "2026-11-01" })
      .set("x-test-uid", ownerUid)
      .expect(400);
    await request(app.getHttpServer())
      .get("/entries/mood-calendar")
      .set("x-test-uid", unique("recipient"))
      .expect(403);
  });

  it("returns previous-year same-day entries only for the authenticated owner", async () => {
    const ownerUid = unique("owner");
    const otherOwnerUid = unique("owner");
    const entries = getDb().collection("users").doc(ownerUid).collection("entries");
    const otherEntries = getDb().collection("users").doc(otherOwnerUid).collection("entries");
    await Promise.all([
      entries.doc("previous-year").set({ title: "Previous year", entryDate: "2025-11-29", entryTime: "09:15", journal: "Personal", mood: 4, isHidden: false, createdAt: new Date("2025-11-29T09:15:00.000Z"), originalText: "private body" }),
      entries.doc("older-year").set({ title: "Older year", entryDate: "2023-11-29", isHidden: false, createdAt: new Date("2023-11-29T09:15:00.000Z") }),
      entries.doc("reference-day").set({ title: "Reference day", entryDate: "2026-11-29", isHidden: false, createdAt: new Date("2026-11-29T09:15:00.000Z") }),
      entries.doc("future-day").set({ title: "Future day", entryDate: "2027-11-29", isHidden: false, createdAt: new Date("2027-11-29T09:15:00.000Z") }),
      entries.doc("different-day").set({ title: "Different day", entryDate: "2025-11-28", isHidden: false, createdAt: new Date("2025-11-28T09:15:00.000Z") }),
      entries.doc("hidden-day").set({ title: "Hidden", entryDate: "2024-11-29", isHidden: true, createdAt: new Date("2024-11-29T09:15:00.000Z") }),
      otherEntries.doc("other-owner").set({ title: "Other owner", entryDate: "2025-11-29", isHidden: false, createdAt: new Date("2025-11-29T09:15:00.000Z") }),
    ]);

    const response = await request(app.getHttpServer())
      .get("/entries/on-this-day")
      .query({ date: "2026-11-29" })
      .set("x-test-uid", ownerUid)
      .expect(200);
    expect(response.body).toEqual({
      date: "2026-11-29",
      entries: [
        { entryId: "previous-year", title: "Previous year", entryDate: "2025-11-29", entryTime: "09:15", journal: "Personal", mood: 4, createdAt: "2025-11-29T09:15:00.000Z" },
        { entryId: "older-year", title: "Older year", entryDate: "2023-11-29", entryTime: null, journal: null, mood: null, createdAt: "2023-11-29T09:15:00.000Z" },
      ],
      totalEntries: 2,
    });
    expect(JSON.stringify(response.body)).not.toContain("private body");

    await request(app.getHttpServer())
      .get("/entries/on-this-day")
      .query({ date: "2026-02-30" })
      .set("x-test-uid", ownerUid)
      .expect(400);
    await request(app.getHttpServer())
      .get("/entries/on-this-day")
      .query({ unknown: "value" })
      .set("x-test-uid", ownerUid)
      .expect(400);
    await request(app.getHttpServer())
      .get("/entries/on-this-day")
      .set("x-test-uid", unique("recipient"))
      .expect(403);
  });
});
