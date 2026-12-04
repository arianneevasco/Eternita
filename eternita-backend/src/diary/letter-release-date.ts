/** Date-only letter releases are interpreted as midnight in Asia/Manila. */
export const LETTER_TIME_ZONE = "Asia/Manila";
export const LETTER_RELEASE_CLOCK = "LETTER_RELEASE_CLOCK";

function parseDateOnly(value: string | undefined): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const utc = Date.UTC(year, month - 1, day);
  const date = new Date(utc);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return utc - 8 * 60 * 60 * 1000;
}

/**
 * Shared release gate for LETTERENTRY and LETTEROFWISHES. `letterDate` is
 * required: a missing or invalid value means never released. `policyDate`
 * adds a second gate; the later Manila midnight wins. The clock is injectable
 * to make exact boundary tests deterministic.
 */
export function isLetterReleaseDateReached(
  letterDate: string | undefined,
  policyDate?: string,
  clock: () => Date = () => new Date(),
): boolean {
  const itemInstant = parseDateOnly(letterDate);
  if (itemInstant === null) return false;
  const policyInstant = policyDate === undefined ? null : parseDateOnly(policyDate);
  if (policyDate !== undefined && policyInstant === null) return false;
  const effectiveInstant = Math.max(itemInstant, policyInstant ?? itemInstant);
  const now = clock().getTime();
  return Number.isFinite(now) && now >= effectiveInstant;
}
