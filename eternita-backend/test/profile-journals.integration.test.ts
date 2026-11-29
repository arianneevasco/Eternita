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
    const stored = (await getDb().collection("users").doc(uid).get()).data();
    expect(stored?.email).toBe("private@example.com");
    expect(stored?.role).toBe("owner");
    expect(stored?.settings).toMatchObject({ darkMode: true, reminderTime: "07:30", autoLockMinutes: 15 });
  });

  it("validates profile updates and prevents immutable or recipient profile changes", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    await getDb().collection("users").doc(ownerUid).set({ role: "owner", name: "Owner", handle: "owner" });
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
});
