import { UnauthorizedException, ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";

const emulatorAvailable = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
jest.setTimeout(30_000);

(emulatorAvailable ? describe : describe.skip)("Firestore diary hash-chain integration", () => {
  let app: INestApplication;
  let getDb: typeof import("../src/config/firebase").getDb;
  let DiaryService: typeof import("../src/diary/diary.service").DiaryService;

  const unique = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  function entryBody(isDraft = true) {
    return {
      title: "Hash entry",
      originalText: "Chain content",
      journal: "diary",
      entryDate: "2026-11-27",
      entryTime: "12:00",
      mood: 4,
      people: [],
      tags: ["family"],
      isDraft,
    };
  }

  beforeAll(async () => {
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
    const legacy = await import("../src/legacy/legacy.service");
    const death = await import("../src/legacy/death-verification.service");
    const gemini = await import("../src/ai/gemini.service");
    const diary = await import("../src/diary/diary.service");
    const exceptions = await import("../src/common/http-exception.filter");
    getDb = config.getDb;
    DiaryService = diary.DiaryService;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(legacy.LegacyService).useFactory({ factory: () => new legacy.LegacyService(getDb()) })
      .overrideProvider(death.DeathVerificationService).useFactory({ factory: () => new death.DeathVerificationService(getDb()) })
      .overrideProvider(gemini.GeminiService).useValue({ getQuestionModelName: () => "test-model", answerQuestion: async () => ({ answer: "[Hash entry — hash]", modelName: "test-model" }) })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new exceptions.HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => { if (app) await app.close(); });

  it("publishes the first and subsequent entries with valid sequence and links", async () => {
    const ownerUid = unique("owner");
    const first = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    const second = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    const firstPublished = await request(app.getHttpServer()).post(`/entries/${first.body.entryId}/publish`).set("x-test-uid", ownerUid).expect(201);
    const secondPublished = await request(app.getHttpServer()).post(`/entries/${second.body.entryId}/publish`).set("x-test-uid", ownerUid).expect(201);

    expect(firstPublished.body.sequence).toBe(1);
    expect(firstPublished.body.previousHash).toBe("GENESIS");
    expect(secondPublished.body.sequence).toBe(2);
    expect(secondPublished.body.previousHash).toBe(firstPublished.body.entryHash);
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(true);
  });

  it("logs ordinary diary mutations atomically without entry content", async () => {
    const ownerUid = unique("owner");
    const activity = getDb().collection("users").doc(ownerUid).collection("activity");
    const created = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid)
      .send(entryBody()).expect(201);
    await request(app.getHttpServer()).patch(`/entries/${created.body.entryId}`).set("x-test-uid", ownerUid)
      .send({ title: "Edited private title" }).expect(200);
    await request(app.getHttpServer()).post(`/entries/${created.body.entryId}/publish`).set("x-test-uid", ownerUid).expect(201);
    await request(app.getHttpServer()).patch(`/entries/${created.body.entryId}/favorite`).set("x-test-uid", ownerUid)
      .send({ isFavorite: true }).expect(200);
    await request(app.getHttpServer()).delete(`/entries/${created.body.entryId}`).set("x-test-uid", ownerUid).expect(200);
    await request(app.getHttpServer()).get(`/entries/${created.body.entryId}`).set("x-test-uid", ownerUid).expect(200);

    const entries = getDb().collection("users").doc(ownerUid).collection("entries");
    const entry = await entries.doc(created.body.entryId).get();
    expect(entry.data()).toMatchObject({ title: "Edited private title", isFavorite: true, isHidden: false, isDraft: false });
    const tombstone = await entries.doc(`hide_${created.body.entryId}`).get();
    expect(tombstone.data()).toMatchObject({
      recordType: "tombstone",
      eventType: "hide",
      targetEntryId: created.body.entryId,
    });
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(true);
    const ownerList = await request(app.getHttpServer()).get("/entries").set("x-test-uid", ownerUid).expect(200);
    expect(ownerList.body.some((listed: any) => listed.entryId === created.body.entryId)).toBe(false);
    const events = (await activity.get()).docs.map((doc) => doc.data());
    expect(events.map((event) => event.action).sort()).toEqual([
      "diaryEntryCreated", "diaryEntryPublished", "diaryEntryUpdated", "entryFavoriteChanged", "entryHidden",
    ]);
    expect(events.every((event) => event.details?.entryId === created.body.entryId)).toBe(true);
    expect(JSON.stringify(events)).not.toMatch(/Edited private title|Chain content|originalText|finalText|password|token/);
    expect((await activity.get()).size).toBe(5);
  });

  it("applies each writing mode while storing and hashing original text", async () => {
    const { calculateVersionedEntryHash } = await import("../src/diary/entry-hash");
    const originalText = "  maria   visited  baguio .  ";
    const cases = [
      { mode: "verbatim", finalText: originalText },
      { mode: "lightfix", finalText: "Maria visited baguio." },
      { mode: "review", finalText: originalText },
    ] as const;

    for (const { mode, finalText } of cases) {
      const ownerUid = unique(`owner-${mode}`);
      await getDb().collection("users").doc(ownerUid).collection("policies").doc("active")
        .set({ status: "active", createdAt: new Date(), compiledPolicy: { defaultMode: mode } });
      const created = await request(app.getHttpServer()).post("/entries")
        .set("x-test-uid", ownerUid)
        .send({ ...entryBody(), originalText })
        .expect(201);

      expect(created.body.originalText).toBe(originalText);
      expect(created.body.finalText).toBe(finalText);
      if (mode === "review") {
        expect(created.body.suggestedText).toBe("Maria visited baguio.");
      } else {
        expect(created.body).not.toHaveProperty("suggestedText");
      }

      await request(app.getHttpServer()).post(`/entries/${created.body.entryId}/publish`)
        .set("x-test-uid", ownerUid).expect(201);

      const stored = await getDb().collection("users").doc(ownerUid)
        .collection("entries").doc(created.body.entryId).get();
      const data = stored.data()!;
      expect(data.originalText).toBe(originalText);
      expect(data.finalText).toBe(finalText);
      expect(data.entryHash).toBe(calculateVersionedEntryHash({
        previousHash: "GENESIS",
        ownerUid,
        entryId: created.body.entryId,
        title: data.title,
        content: originalText,
        suggestedText: data.suggestedText ?? undefined,
        publishedAt: data.publishedAt.toDate(),
      }));
      expect(data.hashVersion).toBe(2);
      expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(true);
    }
  });

  it("uses a per-entry writing mode when selected, otherwise the policy default, and falls back without a policy", async () => {
    const policyOwner = unique("owner-policy-mode");
    await getDb().collection("users").doc(policyOwner).collection("policies").doc("active")
      .set({ status: "active", createdAt: new Date(), compiledPolicy: { defaultMode: "lightfix" } });

    const originalText = "  maria visited baguio  ";
    const requestWithoutMode = entryBody();
    const policyDefault = await request(app.getHttpServer()).post("/entries")
      .set("x-test-uid", policyOwner)
      .send({ ...requestWithoutMode, originalText })
      .expect(201);
    expect(policyDefault.body.writingMode).toBe("lightfix");
    expect(policyDefault.body.finalText).toBe("Maria visited baguio.");

    const perEntryMode = await request(app.getHttpServer()).post("/entries")
      .set("x-test-uid", policyOwner)
      .send({ ...entryBody(), originalText, writingMode: "review" })
      .expect(201);
    expect(perEntryMode.body.writingMode).toBe("review");
    expect(perEntryMode.body.finalText).toBe(originalText);

    const noPolicyOwner = unique("owner-no-policy");
    const fallback = await request(app.getHttpServer()).post("/entries")
      .set("x-test-uid", noPolicyOwner)
      .send({ ...requestWithoutMode, originalText })
      .expect(201);
    expect(fallback.body.writingMode).toBe("verbatim");
    expect(fallback.body.finalText).toBe(originalText);
  });

  it("detects tampering, missing links, and reordered entries", async () => {
    const ownerUid = unique("owner");
    const first = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    const second = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    await request(app.getHttpServer()).post(`/entries/${first.body.entryId}/publish`).set("x-test-uid", ownerUid).expect(201);
    await request(app.getHttpServer()).post(`/entries/${second.body.entryId}/publish`).set("x-test-uid", ownerUid).expect(201);

    const db = getDb();
    const entries = db.collection("users").doc(ownerUid).collection("entries");
    await entries.doc(first.body.entryId).update({ finalText: "tampered" });
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(false);

    await entries.doc(first.body.entryId).update({ finalText: "Chain content", originalText: "tampered" });
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(false);

    await entries.doc(first.body.entryId).update({ originalText: "Chain content", previousHash: "broken" });
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(false);

    const secondSnapshot = await entries.doc(second.body.entryId).get();
    await entries.doc(first.body.entryId).update({ sequence: 2 });
    await entries.doc(second.body.entryId).update({ sequence: 1, previousHash: "GENESIS" });
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(false);
    void secondSnapshot;
  });

  it("stores future messages as entry-chain subtypes and blocks draft/wrong-recipient reads", async () => {
    const ownerUid = unique("owner");
    const recipientUid = unique("recipient");
    const draft = await request(app.getHttpServer()).post("/entries/future-messages")
      .set("x-test-uid", ownerUid)
      .send({ ...entryBody(), title: "Future message", recipientId: recipientUid, releaseDate: "2999-01-01" })
      .expect(201);
    expect(draft.body).toMatchObject({ entryType: "LETTERENTRY", recipientId: recipientUid, releaseDate: "2999-01-01", isReleased: false, isDraft: true });
    const duplicate = await request(app.getHttpServer()).post("/entries/future-messages")
      .set("x-test-uid", ownerUid)
      .send({ ...entryBody(), title: "Future message", recipientId: recipientUid, releaseDate: "2999-01-01" })
      .expect(409);
    expect(duplicate.body.code).toBe("DUPLICATE_LETTER_TITLE_RECIPIENT");

    const draftRead = await request(app.getHttpServer()).get(`/entries/${draft.body.entryId}?ownerUid=${ownerUid}&access=full`)
      .set("x-test-uid", recipientUid).expect(200);
    expect(draftRead.body.accessGranted).toBe(false);

    const published = await request(app.getHttpServer()).post(`/entries/future-messages/${draft.body.entryId}/publish`)
      .set("x-test-uid", ownerUid).expect(201);
    expect(published.body.sequence).toBeDefined();
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(true);

    const wrongRecipient = await request(app.getHttpServer()).get(`/entries/${draft.body.entryId}?ownerUid=${ownerUid}&access=full`)
      .set("x-test-uid", unique("recipient")).expect(200);
    expect(wrongRecipient.body.accessGranted).toBe(false);

    const listed = await request(app.getHttpServer()).get("/entries").set("x-test-uid", ownerUid).expect(200);
    expect(listed.body.find((entry: any) => entry.entryId === draft.body.entryId)).toMatchObject({ entryType: "LETTERENTRY", recipientId: recipientUid, releaseDate: "2999-01-01", isReleased: false });
  });

  it("rejects published edits and serializes concurrent draft publication", async () => {
    const ownerUid = unique("owner");
    const first = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    const second = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    await request(app.getHttpServer()).post(`/entries/${first.body.entryId}/publish`).set("x-test-uid", ownerUid).expect(201);
    await request(app.getHttpServer()).patch(`/entries/${first.body.entryId}`).set("x-test-uid", ownerUid).send({ originalText: "changed" }).expect(409);

    const [publishedFirst, publishedSecond] = await Promise.all([
      request(app.getHttpServer()).post(`/entries/${second.body.entryId}/publish`).set("x-test-uid", ownerUid),
      request(app.getHttpServer()).post(`/entries/${second.body.entryId}/publish`).set("x-test-uid", ownerUid),
    ]);
    expect([publishedFirst.status, publishedSecond.status].sort()).toEqual([201, 409]);
    const conflict = publishedFirst.status === 409 ? publishedFirst : publishedSecond;
    expect(conflict.body).toMatchObject({
      code: "ENTRY_ALREADY_PUBLISHED",
      message: "This entry has already been published.",
    });

    const publishedEntries = await getDb().collection("users").doc(ownerUid).collection("entries")
      .where("isDraft", "==", false).get();
    expect(publishedEntries.size).toBe(2); // First entry plus exactly one publication of the raced draft.
    expect(publishedEntries.docs.filter((document) => document.id === first.body.entryId)).toHaveLength(1);
    expect(publishedEntries.docs.filter((document) => document.id === second.body.entryId)).toHaveLength(1);
    expect(new Set(publishedEntries.docs.map((document) => document.data().sequence)).size).toBe(2);
    expect((await app.get(DiaryService).verifyChain(ownerUid)).isValid).toBe(true);
  });

  it("keeps owner diary access and existing recipient/AI gates intact", async () => {
    const ownerUid = unique("owner");
    const recipientUid = "recipient";
    await getDb().collection("users").doc(ownerUid).set({ uid: ownerUid, role: "owner", deceased: false, lastSeq: 0, lastHash: "GENESIS" });
    const entry = await request(app.getHttpServer()).post("/entries").set("x-test-uid", ownerUid).send(entryBody()).expect(201);
    const ownerRead = await request(app.getHttpServer()).get(`/entries/${entry.body.entryId}`).set("x-test-uid", ownerUid).expect(200);
    expect(ownerRead.body.accessGranted).toBe(true);
    const recipientRead = await request(app.getHttpServer()).get(`/entries/${entry.body.entryId}`).query({ ownerUid }).set("x-test-uid", recipientUid).expect(200);
    expect(recipientRead.body.accessGranted).toBe(false);
    const ai = await request(app.getHttpServer()).post("/ai/ask").set("x-test-uid", recipientUid).send({ ownerUid, question: "question" }).expect(201);
    expect(ai.body.status).toBe("denied");
  });
});
