export type DeathReportState =
  | { deathReportState: "none"; confirmAfter: null }
  | { deathReportState: "pending"; confirmAfter: string }
  | { deathReportState: "confirmed"; confirmAfter: null };

function toDate(value: any): Date | null {
  if (value && typeof value.toDate === "function") return value.toDate();
  return value instanceof Date ? value : null;
}

export async function getDeathReportState(
  db: FirebaseFirestore.Firestore,
  ownerUid: string,
  deceased: boolean,
): Promise<DeathReportState> {
  if (deceased) return { deathReportState: "confirmed", confirmAfter: null };

  const snapshot = await db.collection("users").doc(ownerUid)
    .collection("deathReports").where("status", "==", "pending").get();

  const times = snapshot.docs
    .map((doc) => toDate(doc.data().confirmAfter))
    .filter((date): date is Date => date !== null)
    .sort((a, b) => a.getTime() - b.getTime());

  if (times.length === 0) return { deathReportState: "none", confirmAfter: null };
  return { deathReportState: "pending", confirmAfter: times[0].toISOString() };
}