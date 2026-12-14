import { UnauthorizedException } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { HttpExceptionFilter } from "../src/common/http-exception.filter";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("role authorization HTTP integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  async function seedProfile(uid: string, role: "owner" | "recipient") {
    await getDb().collection("users").doc(uid).set({ uid, role, name: role, handle: unique(role), ...(role === "owner" ? { lastSeq: 0, lastHash: "GENESIS" } : {}) });
  }

  beforeAll(async () => {
    jest.unstable_mockModule("../src/auth/auth.guard", () => ({
      AuthGuard: class TestAuthGuard {
        canActivate(context: any) {
          const req = context.switchToHttp().getRequest();
          const uid = req.headers["x-test-uid"];
          const authorization = req.headers.authorization;
          if (authorization === "Bearer invalid" || typeof uid !== "string" || !uid) {
            throw new UnauthorizedException();
          }
          req.uid = uid;
          return true;
        },
      },
    }));
    jest.unstable_mockModule("../src/auth/firebase-auth.service", () => ({
      FirebaseAuthService: class TestFirebaseAuthService {},
    }));

    const { AppModule } = await import("../src/app.module");
    const config = await import("../src/config/firebase");
    getDb = config.getDb;
    const { LegacyService } = await import("../src/legacy/legacy.service");
    const { GeminiService } = await import("../src/ai/gemini.service");
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LegacyService)
      .useFactory({ factory: () => new LegacyService(getDb()) })
      .overrideProvider(GeminiService)
      .useValue({ getQuestionModelName: () => "test-model", answerQuestion: async () => ({ answer: "test", modelName: "test-model" }) })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it("allows an owner on an owner-only route and rejects a recipient", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    await seedProfile(ownerUid, "owner");
    await seedProfile(recipientUid, "recipient");

    await request(app.getHttpServer())
      .get("/people")
      .set("x-test-uid", ownerUid)
      .expect(200);

    const denied = await request(app.getHttpServer())
      .get("/people")
      .set("x-test-uid", recipientUid)
      .expect(403);
    expect(denied.body).toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("allows a recipient on a recipient-only route and rejects an owner", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    await seedProfile(ownerUid, "owner");
    await seedProfile(recipientUid, "recipient");

    await request(app.getHttpServer())
      .post("/legacy/request")
      .set("x-test-uid", recipientUid)
      .send({ ownerUid })
      .expect(201);

    const denied = await request(app.getHttpServer())
      .post("/legacy/request")
      .set("x-test-uid", ownerUid)
      .send({ ownerUid: unique("other-owner") })
      .expect(403);
    expect(denied.body).toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("returns 401 for missing and invalid Firebase token test requests", async () => {
    await request(app.getHttpServer()).get("/people").expect(401);
    await request(app.getHttpServer())
      .get("/people")
      .set("Authorization", "Bearer invalid")
      .expect(401);
  });
});
