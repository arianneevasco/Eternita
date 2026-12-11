import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parsePolicy } from "../../src/policy/parser";
import { PolicySyntaxError } from "../../src/policy/policy-syntax-error";

const grammar = readFileSync(resolve(__dirname, "../../docs/policy-grammar.ebnf"), "utf8");

/** Extract the policy text immediately following a labelled example comment. */
function readExample(label: string): string {
  const markerStart = grammar.search(new RegExp(`\\(\\*\\s*${label}(?=[:\\s])`));
  if (markerStart < 0) throw new Error(`Missing ${label} example in policy grammar`);

  const markerEnd = grammar.indexOf("*)", markerStart);
  if (markerEnd < 0) throw new Error(`Unterminated ${label} example marker`);

  const lines = grammar.slice(markerEnd + 2).split(/\r?\n/);
  const policyLines: string[] = [];
  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith("(*")) {
      if (policyLines.length > 0) break;
      continue;
    }
    policyLines.push(line.trim());
  }

  if (policyLines.length === 0) throw new Error(`Empty ${label} example in policy grammar`);
  return policyLines.join("\n");
}

describe("examples embedded in the Legacy Policy grammar", () => {
  it.each(["V1", "V2", "V3", "V4", "V5"])("%s parses as a valid policy", (label) => {
    expect(() => parsePolicy(readExample(label))).not.toThrow();
  });

  it.each(["I1", "I2", "I3"])("%s throws PolicySyntaxError", (label) => {
    expect(() => parsePolicy(readExample(label))).toThrow(PolicySyntaxError);
  });
});
