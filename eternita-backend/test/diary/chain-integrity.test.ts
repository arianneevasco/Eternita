import { describe, expect, it, jest } from "@jest/globals";

const mockState: { db: any } = { db: undefined };
jest.mock("../../src/config/firebase", () => ({
  getDb: () => mockState.db,
}));

import {
  assertFirestoreChainValid,
  verifyFirestoreChain,
} from "../../src/diary/chain-integrity";
import { TamperDetected } from "../../src/storage/types";
import {
  calculateEntryHash,
  calculateHideTombstoneHash,
  calculateVersionedEntryHash,
} from "../../src/diary/entry-hash";
import { getWritingModeStrategy } from "../../src/pipeline/writing-modes";

const OWNER = "owner-1";

function entry(overrides: Record<string, any> = {}) {
  return {
    entryId: "e1",
    sequence: 1,
    previousHash: "GENESIS",
    title: "Title",
    originalText: "Hello",
    finalText: "Hello",
    writingMode: "verbatim",
    publishedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

function hashOf(previousHash: string, e: Record<string, any>) {
  return calculateEntryHash({
    previousHash,
    ownerUid: OWNER,
    entryId: e.entryId,
    title: e.title,
    content: e.originalText ?? e.finalText,
    publishedAt: e.publishedAt,
  });
}

function chain(entries: Record<string, any>[], owner: Record<string, any> = {}) {
  const docs = entries.map((data) => ({ id: data.entryId, data: () => data }));
  mockState.db = {
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: true, data: () => owner }),
        collection: () => ({
          where: () => ({
            get: async () => ({ docs }),
          }),
        }),
      }),
    }),
  };
}

function linked(entries: Record<string, any>[]) {
  let previous = "GENESIS";
  return entries.map((e) => {
    const entryHash = hashOf(previous, e);
    const result = { ...e, previousHash: previous, entryHash };
    previous = entryHash;
    return result;
  });
}

describe("verifyFirestoreChain", () => {
  it("accepts a valid single-entry chain", async () => {
    const [e] = linked([entry()]);
    chain([e], { lastSeq: 1, lastHash: e.entryHash });
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(true);
  });

  it("accepts a valid multi-entry chain", async () => {
    const [a, b] = linked([entry(), entry({ entryId: "e2", sequence: 2 })]);
    chain([a, b], { lastSeq: 2, lastHash: b.entryHash });
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(true);
  });

  it("accepts a versioned review entry followed by a hash-chained hide tombstone", async () => {
    const publishedAt = new Date("2026-01-01T00:00:00.000Z");
    const [legacy] = linked([entry()]);
    const suggestedText = getWritingModeStrategy("review").apply("Hello").suggestedText;
    const review: Record<string, any> = {
      ...entry({
        sequence: 2,
        recordType: "entry",
        hashVersion: 2,
        writingMode: "review",
        finalText: "Hello",
        suggestedText,
        publishedAt,
      }),
    };
    const reviewHash = calculateVersionedEntryHash({
      previousHash: legacy.entryHash,
      ownerUid: OWNER,
      entryId: review.entryId,
      title: review.title,
      content: review.originalText,
      suggestedText: review.suggestedText,
      publishedAt,
    });
    const tombstone = {
      entryId: "hide_e1",
      recordType: "tombstone",
      hashVersion: 2,
      eventType: "hide",
      targetEntryId: "e1",
      sequence: 3,
      previousHash: reviewHash,
      publishedAt: new Date("2026-01-02T00:00:00.000Z"),
    };
    const tombstoneHash = calculateHideTombstoneHash({
      previousHash: reviewHash,
      ownerUid: OWNER,
      entryId: tombstone.entryId,
      targetEntryId: tombstone.targetEntryId,
      sequence: tombstone.sequence,
      publishedAt: tombstone.publishedAt,
    });
    const records = [
      legacy,
      { ...review, previousHash: legacy.entryHash, entryHash: reviewHash },
      { ...tombstone, entryHash: tombstoneHash },
    ];
    chain(records, { lastSeq: 3, lastHash: tombstoneHash });

    await expect(verifyFirestoreChain(OWNER)).resolves.toMatchObject({ isValid: true });
  });

  it("rejects a tampered hide tombstone", async () => {
    const tombstone = {
      entryId: "hide_e1",
      recordType: "tombstone",
      hashVersion: 2,
      eventType: "hide",
      targetEntryId: "e1",
      sequence: 1,
      previousHash: "GENESIS",
      publishedAt: new Date("2026-01-02T00:00:00.000Z"),
      entryHash: "incorrect",
    };
    chain([tombstone], { lastSeq: 1, lastHash: "incorrect" });

    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("tombstone hash");
  });

  it("accepts a Firestore Timestamp publication date", async () => {
    const date = new Date("2026-01-01T00:00:00.000Z");
    const [e] = linked([entry({ publishedAt: date })]);
    const withTimestamp = { ...e, publishedAt: { toDate: () => date } };
    chain([withTimestamp], { lastSeq: 1, lastHash: e.entryHash });
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(true);
  });

  it("accepts the legacy zero-hash checkpoint for an empty diary", async () => {
    chain([], { lastSeq: 0, lastHash: "0".repeat(64) });

    await expect(verifyFirestoreChain(OWNER)).resolves.toMatchObject({ isValid: true });
  });

  it("rejects a broken sequence", async () => {
    const [a, b] = linked([entry(), entry({ entryId: "e2", sequence: 3 })]);
    chain([a, b]);
    const result = await verifyFirestoreChain(OWNER);
    expect(result).toMatchObject({ isValid: false, brokenAtEntryId: "e2" });
    expect(result.reason).toContain("sequence");
  });

  it("rejects a broken previous hash", async () => {
    const [a] = linked([entry()]);
    const b = { ...entry({ entryId: "e2", sequence: 2 }), previousHash: "WRONG", entryHash: "x" };
    chain([a, b]);
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("previous hash");
  });

  it("rejects a missing publication date", async () => {
    const e = {
      ...entry(),
      publishedAt: "not-a-date",
      previousHash: "GENESIS",
      entryHash: "irrelevant",
    };
    chain([e]);
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.brokenAtEntryId).toBe("e1");
    expect(result.reason).toContain("publication date");
  });

  it("rejects a writing-mode output mismatch", async () => {
    const [e] = linked([entry({ writingMode: "light-fix", finalText: "changed" })]);
    chain([e]);
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("mode output");
  });

  it("rejects a hash mismatch", async () => {
    const [e] = linked([entry()]);
    chain([{ ...e, entryHash: "tampered" }]);
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("hash does not match");
  });

  it("rejects a sequence checkpoint mismatch", async () => {
    const [e] = linked([entry()]);
    chain([e], { lastSeq: 2, lastHash: e.entryHash });
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("checkpoint");
  });

  it("rejects a hash checkpoint mismatch", async () => {
    const [e] = linked([entry()]);
    chain([e], { lastSeq: 1, lastHash: "wrong" });
    const result = await verifyFirestoreChain(OWNER);
    expect(result.isValid).toBe(false);
    expect(result.reason).toContain("checkpoint");
  });
});

describe("assertFirestoreChainValid", () => {
  it("detects chain metadata from entries when the owner checkpoint is absent", async () => {
    const [e] = linked([entry()]);
    chain([e], {});
    await expect(assertFirestoreChainValid(OWNER)).resolves.toBeUndefined();
  });

  it("throws TamperDetected when no chain metadata exists", async () => {
    chain([], {});
    await expect(assertFirestoreChainValid(OWNER)).rejects.toBeInstanceOf(TamperDetected);
  });

  it("passes for a valid chain with metadata", async () => {
    const [e] = linked([entry()]);
    chain([e], { lastSeq: 1, lastHash: e.entryHash });
    await expect(assertFirestoreChainValid(OWNER)).resolves.toBeUndefined();
  });

  it("throws TamperDetected for an invalid chain", async () => {
    const [e] = linked([entry()]);
    chain([{ ...e, entryHash: "tampered" }], { lastSeq: 1, lastHash: e.entryHash });
    await expect(assertFirestoreChainValid(OWNER)).rejects.toBeInstanceOf(TamperDetected);
  });

  it("fails closed when Firestore throws", async () => {
    mockState.db = {
      collection: () => {
        throw new Error("firestore down");
      },
    };
    await expect(assertFirestoreChainValid(OWNER)).rejects.toBeInstanceOf(TamperDetected);
  });
});
