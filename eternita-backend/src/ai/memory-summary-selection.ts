import type { CandidateEntry, PermittedEntry } from "./access-context";

export const MONTHLY_SUMMARY_ENTRY_LIMIT = 30;

export function selectMonthlyEntries(permitted: PermittedEntry[], candidates: CandidateEntry[]): PermittedEntry[] {
  const byId = new Map(candidates.map((candidate) => [candidate.entryId, candidate]));
  const sorted = [...permitted].sort((left, right) =>
    (left.entryDate ?? "").localeCompare(right.entryDate ?? "") || left.entryId.localeCompare(right.entryId));
  const favorites = sorted.filter((entry) => byId.get(entry.entryId)?.isFavorite === true);
  const others = sorted.filter((entry) => byId.get(entry.entryId)?.isFavorite !== true);
  const chosen = [...favorites.slice(0, MONTHLY_SUMMARY_ENTRY_LIMIT)];
  if (chosen.length >= MONTHLY_SUMMARY_ENTRY_LIMIT || others.length === 0) return chosen;

  const dates = [...new Set(others.map((entry) => entry.entryDate ?? "date unavailable"))];
  const dateQueues = dates.map((date) => others.filter((entry) => (entry.entryDate ?? "date unavailable") === date));
  let cursor = 0;
  while (chosen.length < MONTHLY_SUMMARY_ENTRY_LIMIT && dateQueues.some((queue) => queue.length > 0)) {
    const queue = dateQueues[cursor % dateQueues.length];
    const next = queue.shift();
    if (next) chosen.push(next);
    cursor++;
  }
  return chosen;
}
