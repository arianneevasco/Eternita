import { createHash } from "crypto";

export interface EntryHashInput {
  previousHash: string;
  ownerUid: string;
  entryId: string;
  title: string;
  content: string;
  publishedAt: Date;
}

export function calculateEntryHash(input: EntryHashInput): string {
  const canonical = JSON.stringify({
    previousHash: input.previousHash,
    ownerUid: input.ownerUid,
    entryId: input.entryId,
    title: input.title,
    content: input.content,
    publishedAt: input.publishedAt.toISOString(),
  });

  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function calculateVersionedEntryHash(
  input: EntryHashInput & { suggestedText?: string },
): string {
  const canonical = JSON.stringify({
    hashVersion: 2,
    recordType: "entry",
    previousHash: input.previousHash,
    ownerUid: input.ownerUid,
    entryId: input.entryId,
    title: input.title,
    content: input.content,
    suggestedText: input.suggestedText ?? null,
    publishedAt: input.publishedAt.toISOString(),
  });

  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function calculateHideTombstoneHash(input: {
  previousHash: string;
  ownerUid: string;
  entryId: string;
  targetEntryId: string;
  sequence: number;
  publishedAt: Date;
}): string {
  const canonical = JSON.stringify({
    hashVersion: 2,
    recordType: "tombstone",
    eventType: "hide",
    previousHash: input.previousHash,
    ownerUid: input.ownerUid,
    entryId: input.entryId,
    targetEntryId: input.targetEntryId,
    sequence: input.sequence,
    publishedAt: input.publishedAt.toISOString(),
  });

  return createHash("sha256").update(canonical, "utf8").digest("hex");
}
