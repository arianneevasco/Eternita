import { describe, expect, it } from "@jest/globals";
import {
  calculateEntryHash,
  calculateHideTombstoneHash,
  calculateVersionedEntryHash,
} from "../src/diary/entry-hash";

const publishedAt = new Date("2040-05-01T00:00:00.000Z");

describe("calculateEntryHash", () => {
  it("creates a deterministic hash for the same published entry", () => {
    const input = {
      previousHash: "GENESIS",
      ownerUid: "owner-1",
      entryId: "entry-1",
      title: "A memory",
      content: "A stored memory.",
      publishedAt,
    };

    expect(calculateEntryHash(input)).toBe(calculateEntryHash(input));
  });

  describe("versioned diary hashes", () => {
    it("commits review suggestions separately from original content", () => {
      const input = {
        previousHash: "GENESIS",
        ownerUid: "owner-1",
        entryId: "entry-1",
        title: "A memory",
        content: "Original text.",
        suggestedText: "Corrected suggestion.",
        publishedAt,
      };

      expect(calculateVersionedEntryHash(input)).not.toBe(
        calculateVersionedEntryHash({ ...input, suggestedText: "Tampered suggestion." }),
      );
      expect(calculateVersionedEntryHash(input)).not.toBe(calculateEntryHash(input));
    });

    it("commits tombstones to their target and chain position", () => {
      const input = {
        previousHash: "previous",
        ownerUid: "owner-1",
        entryId: "hide_entry-1",
        targetEntryId: "entry-1",
        sequence: 2,
        publishedAt,
      };

      expect(calculateHideTombstoneHash(input)).not.toBe(
        calculateHideTombstoneHash({ ...input, targetEntryId: "entry-2" }),
      );
      expect(calculateHideTombstoneHash(input)).not.toBe(
        calculateHideTombstoneHash({ ...input, sequence: 3 }),
      );
    });
  });

  it("changes when the previous hash or content changes", () => {
    const input = {
      previousHash: "GENESIS",
      ownerUid: "owner-1",
      entryId: "entry-1",
      title: "A memory",
      content: "A stored memory.",
      publishedAt,
    };

    expect(calculateEntryHash(input)).not.toBe(
      calculateEntryHash({ ...input, previousHash: "different" }),
    );
    expect(calculateEntryHash(input)).not.toBe(
      calculateEntryHash({ ...input, content: "Changed memory." }),
    );
  });
});
