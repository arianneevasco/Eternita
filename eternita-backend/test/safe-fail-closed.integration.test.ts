import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("safe failure endpoint integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;
  let DiaryService: typeof import("../src/diary/diary.service").DiaryService;
  let providerFailure = false;

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  function entryBody() {
    return {
      title: "Safe failure entry",
      originalText: "PROTECTED_DIARY_TEXT_SENTINEL",
      journal: "diary",
      entryDate: "2026-11-27",
      entryTime: "12:00",
      mood: 4,
      people: [],
      tags: ["family"],
      isDraft: true,
      writingMode: "verbatim",
    };
  }

  async function publish(ownerUid: string) {
    const created = await request(app.getHttpServer()).post("/entries")
      .set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    await request(app.getHttpServer()).post(`/entries/${created.body.entryId}/publish`)
      .set("x-test-uid", ownerUid).expect(201);
    return created.body.entryId as string;
  }

  beforeAll(async () => {
    jest.unstable_mockModule("../src/auth/auth.guard", () => ({
      AuthGuard: class TestAuthGuard {
        async canActivate(context: any) {
          const req = context.switchToHttp().getRequest();
          const uid = req.headers["x-test-uid"];
          if (typeof uid !== "string" || !uid) throw new UnauthorizedException();
          const { getDb } = await import("../src/config/firebase");
          const ref = getDb().collection("users").doc(uid);
          if (!(await ref.get()).exists) {
            await ref.set({ uid, role: "owner", lastSeq: 0, lastHash: "GENESIS" });
          }
          req.uid = uid;
          return true;
        }
      },
    }));
    jest.unstable_mockModule("../src/auth/firebase-auth.service", () => ({ FirebaseAuthService: class TestFirebaseAuthService {} }));

    const { AppModule } = await import("../src/app.module");
    const config = await import("../src/config/firebase");
    const legacy = await import("../src/legacy/legacy.service");
    const death = await import("../src/legacy/death-verification.service");
    const gemini = await import("../src/ai/gemini.service");
    const exceptions = await import("../src/common/http-exception.filter");
    const diary = await import("../src/diary/diary.service");
    getDb = config.getDb;
    DiaryService = diary.DiaryService;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(legacy.LegacyService).useFactory({ factory: () => new legacy.LegacyService(getDb()) })
      .overrideProvider(death.DeathVerificationService).useFactory({ factory: () => new death.DeathVerificationService(getDb()) })
      .overrideProvider(gemini.GeminiService).useValue({
        getQuestionModelName: () => "test-model",
        answerQuestion: async () => {
          if (providerFailure) throw new Error("PROVIDER_PRIVATE_DIAGNOSTIC");
          return { answer: "A safe answer.", modelName: "test-model" };
        },
        summarizeEntries: async () => {
          if (providerFailure) throw new Error("PROVIDER_PRIVATE_DIAGNOSTIC");
          return { answer: "A safe summary.", modelName: "test-model" };
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new exceptions.HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => { if (app) await app.close(); });

  it("denies direct, AI, and summary reads on an invalid chain without changing endpoint envelopes", async () => {
    const ownerUid = unique("owner");
    const entryId = await publish(ownerUid);
    await getDb().collection("users").doc(ownerUid).collection("entries").doc(entryId)
      .update({ entryHash: "tampered-hash" });

    const direct = await request(app.getHttpServer()).get(`/entries/${entryId}?ownerUid=${ownerUid}&access=full`)
      .set("x-test-uid", ownerUid).expect(200);
    expect(direct.body).toEqual({ accessGranted: false, message: "This entry is not available." });

    const ask = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", ownerUid)
      .send({ ownerUid, question: "What does my diary say?" }).expect(201);
    expect(Object.keys(ask.body).sort()).toEqual(["accessLevels", "answer", "citations", "error", "selectedEntryIds", "status"]);
    expect(ask.body).toMatchObject({
      status: "error",
      answer: "I cannot answer this request right now.",
      error: { code: "AI_BACKEND_ERROR", message: "The AI service could not complete the request." },
      citations: [],
      selectedEntryIds: [],
      accessLevels: {},
    });
    expect(JSON.stringify(ask.body)).not.toContain("PROTECTED_DIARY_TEXT_SENTINEL");
    expect(JSON.stringify(ask.body)).not.toContain("tampered-hash");

    const summary = await request(app.getHttpServer()).post("/entries/summaries/weekly")
      .set("x-test-uid", ownerUid).send({ ownerUid, weekOf: "2026-11-27" }).expect(201);
    expect(Object.keys(summary.body).sort()).toEqual(["citations", "error", "period", "status", "summary"]);
    expect(summary.body).toMatchObject({
      status: "error",
      summary: "I cannot summarize this request right now.",
      error: { code: "AI_BACKEND_ERROR", message: "The AI service could not complete the request." },
      citations: [],
    });
    expect(JSON.stringify(summary.body)).not.toContain("PROTECTED_DIARY_TEXT_SENTINEL");
    expect(JSON.stringify(summary.body)).not.toContain("tampered-hash");

    const verification = await app.get(DiaryService).verifyChain(ownerUid);
    expect(Object.keys(verification).sort()).toEqual(["brokenAtEntryId", "isValid", "reason"]);
    expect(verification.isValid).toBe(false);
  });

  it("returns generic AI and summary errors without provider diagnostics or diary text", async () => {
    const ownerUid = unique("owner");
    await publish(ownerUid);
    providerFailure = true;

    const ask = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", ownerUid)
      .send({ ownerUid, question: "What does my diary say?" }).expect(201);
    expect(Object.keys(ask.body).sort()).toEqual(["accessLevels", "answer", "citations", "error", "selectedEntryIds", "status"]);
    expect(ask.body).toMatchObject({
      status: "error",
      answer: "I cannot answer this request right now.",
      error: { code: "AI_BACKEND_ERROR", message: "The AI service could not complete the request." },
      citations: [],
      selectedEntryIds: [],
      accessLevels: {},
    });
    expect(JSON.stringify(ask.body)).not.toContain("PROVIDER_PRIVATE_DIAGNOSTIC");
    expect(JSON.stringify(ask.body)).not.toContain("PROTECTED_DIARY_TEXT_SENTINEL");

    const summary = await request(app.getHttpServer()).post("/entries/summaries/weekly")
      .set("x-test-uid", ownerUid).send({ ownerUid, weekOf: "2026-11-27" }).expect(201);
    expect(Object.keys(summary.body).sort()).toEqual(["citations", "error", "period", "status", "summary"]);
    expect(summary.body).toMatchObject({
      status: "error",
      summary: "I cannot summarize this request right now.",
      error: { code: "AI_BACKEND_ERROR", message: "The AI service could not complete the request." },
      citations: [],
    });
    expect(JSON.stringify(summary.body)).not.toContain("PROVIDER_PRIVATE_DIAGNOSTIC");
    expect(JSON.stringify(summary.body)).not.toContain("PROTECTED_DIARY_TEXT_SENTINEL");
    providerFailure = false;
  });
});
