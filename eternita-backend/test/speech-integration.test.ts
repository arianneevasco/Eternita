import { Logger, UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { inspect } from "node:util";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("speech HTTP integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;
  const transcribeAudio = jest.fn(async (_buffer: Buffer, _mimeType: string): Promise<string> => "");

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const send = (uid: string, buf: Buffer, type: string) =>
    request(app.getHttpServer()).post("/speech/transcribe")
      .set("x-test-uid", uid).attach("audio", buf, { filename: "a.webm", contentType: type });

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
    const configModule = await import("../src/config/firebase");
    const { GeminiService } = await import("../src/ai/gemini.service");
    getDb = configModule.getDb;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GeminiService)
      .useValue({ transcribeAudio })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  beforeEach(() => {
    transcribeAudio.mockReset();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it("returns a transcript for a valid upload", async () => {
    transcribeAudio.mockResolvedValue(JSON.stringify({ transcript: "hello world", language: "en" }));
    const res = await send(unique("owner"), Buffer.from("abc"), "audio/webm").expect(201);
    expect(res.body).toEqual({ transcript: "hello world", language: "en" });
  });

  it("rejects unauthenticated requests", async () => {
    await request(app.getHttpServer()).post("/speech/transcribe")
      .attach("audio", Buffer.from("abc"), { filename: "a.webm", contentType: "audio/webm" })
      .expect(401);
  });

  it("rejects a wrong content type", async () => {
    await send(unique("owner"), Buffer.from("abc"), "audio/flac").expect(400);
  });

  it("rejects a missing file", async () => {
    await request(app.getHttpServer()).post("/speech/transcribe")
      .set("x-test-uid", unique("owner"))
      .expect(400);
  });

  it("rejects an oversized file", async () => {
    await send(unique("owner"), Buffer.alloc(10 * 1024 * 1024 + 1), "audio/webm").expect(413);
  });

  it("returns a neutral 500 on provider error", async () => {
    transcribeAudio.mockRejectedValue(new Error("provider secret detail"));
    const res = await send(unique("owner"), Buffer.from("abc"), "audio/webm").expect(500);
    expect(JSON.stringify(res.body)).not.toContain("provider secret detail");
  });

  it("returns the neutral 500 for an empty transcript", async () => {
    transcribeAudio.mockResolvedValue(JSON.stringify({ transcript: "", language: "en" }));
    await send(unique("owner"), Buffer.from("abc"), "audio/webm").expect(500);
  });

  it("does not leak the transcript to logs or error bodies", async () => {
    const transcript = "private speech transcript";
    transcribeAudio.mockResolvedValue(JSON.stringify({ transcript, unexpected: true }));
    const consoleSpies = [
      jest.spyOn(console, "log").mockImplementation(() => undefined),
      jest.spyOn(console, "warn").mockImplementation(() => undefined),
      jest.spyOn(console, "error").mockImplementation(() => undefined),
    ];
    const loggerSpies = [
      jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined),
      jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined),
      jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined),
    ];

    try {
      const res = await send(unique("owner"), Buffer.from("abc"), "audio/webm").expect(500);
      expect(JSON.stringify(res.body)).not.toContain(transcript);
      const loggedCalls = [...consoleSpies, ...loggerSpies].flatMap((spy) => spy.mock.calls);
      expect(loggedCalls.some((call) => inspect(call).includes(transcript))).toBe(false);
    } finally {
      [...consoleSpies, ...loggerSpies].forEach((spy) => spy.mockRestore());
    }
  });

  it("writes nothing to Firestore", async () => {
    const owner = unique("owner");
    transcribeAudio.mockResolvedValue(JSON.stringify({ transcript: "hello world", language: "en" }));
    await send(owner, Buffer.from("abc"), "audio/webm").expect(201);

    const db = getDb();
    const ownerReference = db.collection("users").doc(owner);
    const usersCountBefore = (await db.collection("users").get()).size;
    await send(owner, Buffer.from("abc"), "audio/webm").expect(201);
    const usersCountAfter = (await db.collection("users").get()).size;
    const subcollections = await ownerReference.listCollections();
    const subcollectionDocumentCount = (await Promise.all(
      subcollections.map(async (collection) => (await collection.get()).size),
    )).reduce((total, count) => total + count, 0);

    expect(usersCountAfter).toBe(usersCountBefore);
    expect(subcollectionDocumentCount).toBe(0);
  });
});