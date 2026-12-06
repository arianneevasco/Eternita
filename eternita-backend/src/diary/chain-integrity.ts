import { getDb } from "../config/firebase";
import { TamperDetected } from "../storage/types";
import { calculateEntryHash } from "./entry-hash";
import { getWritingModeStrategy, isWritingMode } from "../pipeline/writing-modes";

export interface ChainVerification {
  isValid: boolean;
  brokenAtEntryId: string | null;
  reason: string | null;
}

export interface ChainIntegrityVerifier {
  assertFirestoreChainValid(ownerUid: string): Promise<void>;
}

export const CHAIN_INTEGRITY = Symbol("CHAIN_INTEGRITY");
export const chainIntegrityProvider = {
  provide: CHAIN_INTEGRITY,
  useValue: { assertFirestoreChainValid },
};

export async function verifyFirestoreChain(ownerUid: string): Promise<ChainVerification> {
  const db = getDb();
  const ownerSnapshot = await db.collection("users").doc(ownerUid).get();
  const snapshot = await db
    .collection("users")
    .doc(ownerUid)
    .collection("entries")
    .where("isDraft", "==", false)
    .get();
  const entries: Array<Record<string, any>> = snapshot.docs
    .map((document): Record<string, any> => ({
      entryId: document.id,
      ...(document.data() as Record<string, any>),
    }))
    .sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0));

  let previousHash = "GENESIS";
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const expectedSequence = index + 1;
    if (entry.sequence !== expectedSequence) {
      return invalid(entry.entryId, "Published entry sequence is broken.");
    }
    if (entry.previousHash !== previousHash) {
      return invalid(entry.entryId, "Published entry previous hash is broken.");
    }

    const publishedAt = asDate(entry.publishedAt);
    if (!publishedAt) {
      return invalid(entry.entryId, "Published entry has no valid publication date.");
    }

    const expectedFinalText = isWritingMode(entry.writingMode)
      ? getWritingModeStrategy(entry.writingMode).apply(entry.originalText).finalText
      : entry.originalText;
    if ((entry.finalText ?? entry.originalText) !== expectedFinalText) {
      return invalid(entry.entryId, "Published entry mode output does not match its original text.");
    }

    const expectedHash = calculateEntryHash({
      previousHash,
      ownerUid,
      entryId: entry.entryId,
      title: entry.title,
      content: entry.originalText ?? entry.finalText,
      publishedAt,
    });
    if (entry.entryHash !== expectedHash) {
      return invalid(entry.entryId, "Published entry hash does not match its content.");
    }
    previousHash = entry.entryHash;
  }

  const owner = ownerSnapshot.data();
  const finalEntryId = entries.length ? entries[entries.length - 1].entryId : null;
  if (typeof owner?.lastSeq === "number" && owner.lastSeq !== entries.length) {
    return invalid(finalEntryId, "Published entry count does not match its checkpoint.");
  }
  if (typeof owner?.lastHash === "string" && owner.lastHash !== (entries.length ? entries[entries.length - 1].entryHash : "GENESIS")) {
    return invalid(finalEntryId, "Published entry hash does not match its checkpoint.");
  }

  return { isValid: true, brokenAtEntryId: null, reason: null };
}

export async function assertFirestoreChainValid(ownerUid: string): Promise<void> {
  try {
    const hasMetadata = await hasFirestoreChainMetadata(ownerUid);
    if (!hasMetadata) {
      throw new TamperDetected();
    }
    const result = await verifyFirestoreChain(ownerUid);
    if (result.isValid) return;
    // Details remain internal; the HTTP boundary returns a neutral denial.
    throw new TamperDetected(result.reason ?? "Tamper detected.");
  } catch (error) {
    if (error instanceof TamperDetected) throw error;
    // An unavailable verifier cannot establish integrity, so fail closed too.
    throw new TamperDetected("Chain verification failed.");
  }
}

async function hasFirestoreChainMetadata(ownerUid: string): Promise<boolean> {
  const db = getDb();
  const owner = await db.collection("users").doc(ownerUid).get();
  const data = owner.data();
  if (typeof data?.lastSeq === "number" || typeof data?.lastHash === "string") return true;
  const entries = await db.collection("users").doc(ownerUid).collection("entries")
    .where("isDraft", "==", false).get();
  return entries.docs.some((document) => {
    const entry = document.data();
    return typeof entry.sequence === "number"
      || typeof entry.previousHash === "string"
      || typeof entry.entryHash === "string"
      || entry.publishedAt !== undefined;
  });
}

function invalid(entryId: string | null, reason: string): ChainVerification {
  return { isValid: false, brokenAtEntryId: entryId, reason };
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return value.toDate();
  }
  return null;
}
