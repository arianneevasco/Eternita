import { compilePolicy, getLetterReleaseId } from "../src/policy/compiler";
import { evaluatePolicy } from "../src/policy/prolog-evaluator";
import { expect, test } from "@jest/globals";
import { readFileSync } from "node:fs";
import path from "node:path";

const policy = readFileSync(
  path.join(__dirname, "policy", "sample-policy.txt"),
  "utf8",
);

test("compiles permissions and preserves deny rules", () => {
  const result = compilePolicy(policy, [
    { entryId: "entry_family", tags: ["family"] },
    { entryId: "entry_travel", tags: ["travel"] },
    { entryId: "entry_health", tags: ["health"] },
    { entryId: "entry_maria", people: ["maria"] },
  ]);

  expect(result.facts).toContain(
    "grant(maria,entry_maria,existence)."
  );

  expect(result.facts).toContain(
    "grant(maria,entry_family,summary)."
  );

  expect(result.facts).toContain(
    "grant(maria,entry_travel,full)."
  );

  expect(result.facts).toContain(
    "deny(maria,entry_health,summary)."
  );

  expect(result.defaultMode).toBe("verbatim");
  expect(result.custodyDeclarations).toEqual([
    { to: "juan" },
  ]);
  expect(result.releases).toEqual([
    {
      id: getLetterReleaseId("To my daughter"),
      to: "maria",
      title: "To my daughter",
      date: "2040-05-01",
    },
  ]);
});

test("emits deterministic Prolog facts for every statement type and loads them", async () => {
  const result = compilePolicy(policy, [
    { entryId: "entry_family", tags: ["family"] },
    { entryId: "entry_travel", tags: ["travel"] },
    { entryId: "entry_health", tags: ["health"] },
    { entryId: "entry_maria", people: ["maria"] },
  ]);

  expect(result.facts).toEqual([
    "protocol(maria).",
    "grant(maria,entry_maria,existence).",
    "grant(maria,entry_family,summary).",
    "grant(maria,entry_travel,full).",
    "deny(maria,entry_health,summary).",
    `letter_release('${getLetterReleaseId("To my daughter")}',maria,'2040-05-01').`,
    "custody_transfer(juan).",
    "default_writing_mode(verbatim).",
  ]);

  const resultFromProlog = await evaluatePolicy({
    facts: result.facts.join("\n"),
    query: "access_allowed(maria, entry_travel, full).",
  });
  expect(resultFromProlog).toEqual({ allowed: true });
});

test("rejects unknown protocol and custody people when registry validation is enabled", () => {
  const knownPeople = new Set(["maria"]);
  expect(() => compilePolicy(
    `protocol stranger:
  may read full of entries tagged family`,
    [],
    {},
    { knownPeople },
  )).toThrow('Line 1: unknown person "stranger" in protocol');

  expect(() => compilePolicy(
    `protocol maria:
  transfer custody to stranger`,
    [],
    {},
    { knownPeople },
  )).toThrow('Line 2: unknown person "stranger" in custody transfer');

  expect(() => compilePolicy(
    `protocol maria:\n  may see existence of entries mentioning stranger`,
    [],
    {},
    { knownPeople },
  )).toThrow('Line 2: unknown person "stranger" in mention condition');
});

test("rejects letter recipients that do not match the protocol", () => {
  expect(() => compilePolicy(
    `protocol maria:
  release letter A to juan when date 2040-05-01`,
  )).toThrow('Letter recipient must match the surrounding protocol');
});

test("maps symbolic protocol identities to real Firebase UIDs safely", () => {
  const result = compilePolicy(
    `protocol beneficiary:\n  may read full of entries tagged family`,
    [{ entryId: "entry_family", tags: ["family"] }],
    { beneficiary: "firebase-user-123_ABC" },
  );

  expect(result.facts).toContain(
    "grant('firebase-user-123_ABC',entry_family,full).",
  );
});
