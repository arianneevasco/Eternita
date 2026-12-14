import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parsePolicy } from "../../src/policy/parser";

const handoutSample = [
  "protocol maria:",
  "may see existence of entries mentioning maria",
  'may read summary of entries tagged "family"',
  'release letter "To my daughter" to maria when date >= 2040-05-01',
  "transfer custody to adam_jr if trustee unavailable for 90 days",
  "default writing mode: light_fix",
].join("\n");

const samplePolicy = readFileSync(resolve(__dirname, "sample-policy.txt"), "utf8");
const teamSamples = [
  samplePolicy,
  "protocol ana:\n  release letter To my daughter to ana when date 2040-05-01\n  default writing mode lightfix",
  "protocol maria:\n  may read full of entries tagged travel\nprotocol juan:\n  default writing mode verbatim",
];

describe("handout and team policy samples", () => {
  it("parses the handout sample including its extended syntax", () => {
    const ast = parsePolicy(handoutSample);
    expect(ast.protocols[0].statements.map((statement) => statement.type)).toEqual([
      "see", "see", "release", "custody", "mode",
    ]);
    expect(ast.protocols[0].statements[2]).toMatchObject({ type: "release", on: "2040-05-01", comparison: ">=" });
    expect(ast.protocols[0].statements[3]).toMatchObject({ type: "custody", condition: { kind: "trustee-unavailable", days: 90 } });
    expect(ast.protocols[0].statements[4]).toMatchObject({ type: "mode", mode: "lightfix" });
  });

  it.each(teamSamples.map((source, index) => [`team sample ${index + 1}`, source]))("parses %s", (_label, source) => {
    expect(() => parsePolicy(source as string)).not.toThrow();
  });
});
