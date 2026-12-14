// These programs were drafted by the team and must be confirmed by a teammate.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compilePolicy, getLetterReleaseId } from "../src/policy/compiler";
import { evaluatePolicy } from "../src/policy/prolog-evaluator";
import { parsePolicy } from "../src/policy/parser";
import { PolicySyntaxError } from "../src/policy/policy-syntax-error";

const fixtureDirectory = resolve(__dirname, "fixtures/policy-programs");

function readFixture(name: string): string {
  return readFileSync(resolve(fixtureDirectory, name), "utf8");
}

function splitProtocolSources(source: string): string[] {
  const protocols: string[][] = [];
  for (const line of source.split(/\r?\n/)) {
    if (line.startsWith("protocol ") && protocols.length > 0) protocols.push([]);
    if (protocols.length === 0) protocols.push([]);
    protocols[protocols.length - 1].push(line);
  }
  return protocols.map((lines) => lines.join("\n").trim()).filter(Boolean);
}

describe("team policy program fixtures", () => {
  it.each([
    ["team-program-1.policy", [3, 2]],
    ["team-program-2.policy", [3, 2]],
    ["team-program-3.policy", [2, 2]],
  ])("parses %s with the expected protocol and statement counts", (file, statementCounts) => {
    const program = parsePolicy(readFixture(file));
    expect(program.protocols).toHaveLength(2);
    expect(program.protocols.map((protocol) => protocol.statements.length)).toEqual(statementCounts);
  });

  it("preserves program 1 access, verb, topic, and quoted-topic details", () => {
    const program = parsePolicy(readFixture("team-program-1.policy"));
    const [maria, juan] = program.protocols;

    expect(maria.name).toBe("maria");
    expect(maria.statements.map(({ type, ...statement }) => ({ type, ...statement }))).toEqual([
      { type: "see", allow: true, kind: "full", by: "mentions", value: "family", line: 2 },
      { type: "see", allow: true, kind: "summary", by: "tag", value: "travel", line: 3 },
      { type: "see", allow: false, kind: "full", by: "mentions", value: "health", line: 4 },
    ]);
    expect(juan.name).toBe("juan");
    expect(juan.statements.map(({ type, ...statement }) => ({ type, ...statement }))).toEqual([
      { type: "see", allow: true, kind: "summary", by: "tag", value: "travel", line: 7 },
      { type: "see", allow: true, kind: "existence", by: "mentions", value: "health checkup", line: 8 },
    ]);
  });

  it("preserves program 2 release dates, titles, comparators, and normalized modes", () => {
    const program = parsePolicy(readFixture("team-program-2.policy"));
    const [ana, luis] = program.protocols;

    expect(ana.statements).toMatchObject([
      { type: "release", title: "graduation wishes", to: "ana", on: "2030-06-15", comparison: ">=" },
      { type: "mode", mode: "lightfix" },
      { type: "see", allow: true, kind: "summary", by: "mentions", value: "school" },
    ]);
    expect(luis.statements).toMatchObject([
      { type: "release", title: "birthday note", to: "luis", on: "2032-01-01", comparison: "on" },
      { type: "mode", mode: "review" },
    ]);
  });

  it("preserves program 3 custody transfers and the optional condition duration", () => {
    const program = parsePolicy(readFixture("team-program-3.policy"));
    const [carlos, rosa] = program.protocols;

    expect(carlos.statements).toMatchObject([
      { type: "custody", to: "ana", condition: { kind: "trustee-unavailable", days: 30 } },
      { type: "see", allow: true, kind: "full", by: "tag", value: "finance" },
    ]);
    expect(rosa.statements).toMatchObject([
      { type: "custody", to: "carlos" },
      { type: "see", allow: true, kind: "existence", by: "mentions", value: "family trip" },
    ]);
    expect(rosa.statements[0]).not.toHaveProperty("condition");
  });

  it("compiles program 1 and checks allowed and denied people at every access level", async () => {
    const compiled = compilePolicy(readFixture("team-program-1.policy"), [
      { entryId: "family_entry", people: ["family"] },
      { entryId: "travel_entry", tags: ["travel"] },
      { entryId: "health_entry", people: ["health"] },
      { entryId: "checkup_entry", people: ["health checkup"] },
    ]);
    expect(compiled.facts).toEqual([
      "protocol(maria).",
      "grant(maria,family_entry,full).",
      "grant(maria,travel_entry,summary).",
      "deny(maria,health_entry,full).",
      "protocol(juan).",
      "grant(juan,travel_entry,summary).",
      "grant(juan,checkup_entry,existence).",
      "default_writing_mode(verbatim).",
    ]);

    const facts = compiled.facts.join("\n");
    await expect(evaluatePolicy({ facts, query: "access_allowed(maria, family_entry, full)." }))
      .resolves.toEqual({ allowed: true });
    await expect(evaluatePolicy({ facts, query: "access_allowed(juan, family_entry, full)." }))
      .resolves.toEqual({ allowed: false });
    await expect(evaluatePolicy({ facts, query: "access_allowed(maria, travel_entry, summary)." }))
      .resolves.toEqual({ allowed: true });
    await expect(evaluatePolicy({ facts, query: "access_allowed(carlos, travel_entry, summary)." }))
      .resolves.toEqual({ allowed: false });
    await expect(evaluatePolicy({ facts, query: "access_allowed(juan, checkup_entry, existence)." }))
      .resolves.toEqual({ allowed: true });
    await expect(evaluatePolicy({ facts, query: "access_allowed(maria, checkup_entry, existence)." }))
      .resolves.toEqual({ allowed: false });
    await expect(evaluatePolicy({ facts, query: "access_allowed(maria, health_entry, full)." }))
      .resolves.toEqual({ allowed: false });
  });

  it("compiles program 2 protocols separately and checks the summary grant", async () => {
    const source = readFixture("team-program-2.policy");
    const protocolSources = splitProtocolSources(source);
    expect(protocolSources).toHaveLength(2);

    // The compiler treats writing mode as policy-wide and rejects conflicting defaults,
    // so compile each fixture protocol independently without changing that behavior.
    const ana = compilePolicy(protocolSources[0], [
      { entryId: "school_entry", people: ["school"] },
    ]);
    const luis = compilePolicy(protocolSources[1]);
    const anaReleaseId = getLetterReleaseId("graduation wishes");
    const luisReleaseId = getLetterReleaseId("birthday note");
    expect(ana.facts).toEqual([
      "protocol(ana).",
      `letter_release(${anaReleaseId},ana,'2030-06-15').`,
      "grant(ana,school_entry,summary).",
      "default_writing_mode(lightfix).",
    ]);
    expect(luis.facts).toEqual([
      "protocol(luis).",
      `letter_release('${luisReleaseId}',luis,'2032-01-01').`,
      "default_writing_mode(review).",
    ]);

    const facts = [...ana.facts, ...luis.facts].join("\n");
    await expect(evaluatePolicy({ facts, query: "access_allowed(ana, school_entry, summary)." }))
      .resolves.toEqual({ allowed: true });
    await expect(evaluatePolicy({ facts, query: "access_allowed(luis, school_entry, summary)." }))
      .resolves.toEqual({ allowed: false });
  });

  it("compiles program 3 custody declarations and checks allowed and denied people", async () => {
    const compiled = compilePolicy(readFixture("team-program-3.policy"), [
      { entryId: "finance_entry", tags: ["finance"] },
      { entryId: "trip_entry", people: ["family trip"] },
    ]);
    expect(compiled.facts).toEqual([
      "protocol(carlos).",
      "custody_transfer_if(ana,trustee_unavailable,30).",
      "grant(carlos,finance_entry,full).",
      "protocol(rosa).",
      "custody_transfer(carlos).",
      "grant(rosa,trip_entry,existence).",
      "default_writing_mode(verbatim).",
    ]);
    expect(compiled.custodyDeclarations).toEqual([
      { to: "ana", condition: { kind: "trustee-unavailable", days: 30 } },
      { to: "carlos" },
    ]);

    const facts = compiled.facts.join("\n");
    await expect(evaluatePolicy({ facts, query: "access_allowed(carlos, finance_entry, full)." }))
      .resolves.toEqual({ allowed: true });
    await expect(evaluatePolicy({ facts, query: "access_allowed(rosa, finance_entry, full)." }))
      .resolves.toEqual({ allowed: false });
    await expect(evaluatePolicy({ facts, query: "access_allowed(ana, finance_entry, full)." }))
      .resolves.toEqual({ allowed: false });
    await expect(evaluatePolicy({ facts, query: "access_allowed(rosa, trip_entry, existence)." }))
      .resolves.toEqual({ allowed: true });
    await expect(evaluatePolicy({ facts, query: "access_allowed(carlos, trip_entry, existence)." }))
      .resolves.toEqual({ allowed: false });
  });

  it("rejects program 4 with a duplicate-protocol syntax error", () => {
    let error: unknown;
    try {
      parsePolicy(readFixture("team-program-4-invalid.policy"));
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(PolicySyntaxError);
    expect(error).toMatchObject({
      line: 4,
      column: 1,
      expected: "unique protocol name",
      message: 'PolicySyntaxError at line 4, column 1: Duplicate protocol for "maria"',
    });
  });
});
