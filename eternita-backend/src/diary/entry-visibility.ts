import { getDb } from "../config/firebase";

export async function getHiddenEntryIds(ownerUid: string): Promise<Set<string>> {
  const entries = getDb().collection("users").doc(ownerUid).collection("entries");
  const tombstones = await entries.where("recordType", "==", "tombstone").get();
  const hiddenIds = new Set<string>();
  for (const document of tombstones.docs) {
    const data = document.data();
    if (data.eventType === "hide" && typeof data.targetEntryId === "string") {
      hiddenIds.add(data.targetEntryId);
    }
  }
  return hiddenIds;
}
