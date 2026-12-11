import { AmbiguousName } from "../common/ambiguous-name";

export interface RegisteredPersonProfile {
  uid: string;
  name?: unknown;
  handle?: unknown;
  aliases?: unknown;
}

interface NameMatch {
  start: number;
  end: number;
  uid: string;
  reference: string;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function profileNames(profile: RegisteredPersonProfile): string[] {
  const values = [
    profile.name,
    profile.handle,
    ...(Array.isArray(profile.aliases) ? profile.aliases : []),
  ];
  const names = new Set<string>();

  for (const value of values) {
    if (typeof value !== "string") continue;
    const normalized = normalizeName(value);
    if (!normalized) continue;
    names.add(normalized);
    const firstName = normalized.split(" ", 1)[0];
    if (firstName) names.add(firstName);
  }

  return [...names];
}

export function assertQuestionNamesUnambiguous(
  question: string,
  profiles: RegisteredPersonProfile[],
): void {
  const normalizedQuestion = ` ${normalizeName(question)} `;
  const matches: NameMatch[] = [];

  for (const profile of profiles) {
    for (const reference of profileNames(profile)) {
      const phrase = ` ${reference} `;
      let offset = 0;
      while (offset < normalizedQuestion.length) {
        const start = normalizedQuestion.indexOf(phrase, offset);
        if (start === -1) break;
        matches.push({
          start,
          end: start + phrase.length,
          uid: profile.uid,
          reference,
        });
        offset = start + 1;
      }
    }
  }

  const matchesByStart = new Map<number, NameMatch[]>();
  for (const match of matches) {
    const atStart = matchesByStart.get(match.start) ?? [];
    atStart.push(match);
    matchesByStart.set(match.start, atStart);
  }

  for (const atStart of matchesByStart.values()) {
    const longestMatchLength = Math.max(...atStart.map((match) => match.end));
    const longestMatches = atStart.filter((match) => match.end === longestMatchLength);
    const matchingUids = new Set(longestMatches.map((match) => match.uid));
    if (matchingUids.size > 1) {
      throw new AmbiguousName(longestMatches[0].reference);
    }
  }
}
