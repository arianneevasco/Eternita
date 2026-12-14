import { createHash } from "crypto";
import { parsePolicy } from "./parser";
import {
  PolicyProgram,
  WritingMode,
} from "./ast";
import { Beneficiary } from "../domain/Beneficiary";
import { Grant } from "../domain/Grant";
import { Protocol as DomainProtocol } from "../domain/Protocol";

export interface CompiledPolicy {
  schemaVersion: 1;
  facts: string[];
  releases: {
    id: string;
    to: string;
    title: string;
    date: string;
  }[];
  custodyDeclarations: {
    to: string;
    condition?: { kind: "trustee-unavailable"; days: number };
  }[];
  defaultMode: WritingMode;
}

export interface PolicyEntry {
  entryId: string;
  people?: string[];
  tags?: string[];
}

export interface CompilePolicyOptions {
  /** When provided, symbolic people must resolve to a registered identity. */
  knownPeople?: ReadonlySet<string>;
}

const NAME =
  /^[a-z][a-z0-9_]{0,30}$/;

function checkedName(
  value: string,
  line: number
): string {
  if (!NAME.test(value)) {
    throw new Error(
      `Line ${line}: invalid identifier "${value}"`
    );
  }

  return value;
}

export function getLetterReleaseId(title: string): string {
  const normalized = title.trim();

  if (!normalized) {
    throw new Error(
      "Letter title must not be empty"
    );
  }

  return createHash("sha256")
    .update(normalized, "utf8")
    .digest("hex");
}

function prologAtom(value: string): string {
  if (/^[a-z][a-zA-Z0-9_]*$/.test(value)) {
    return value;
  }

  return `'${value.replace(/'/g, "''")}'`;
}

export function compilePolicy(
  source: string,
  entries: PolicyEntry[] = [],
  identityMap: Record<string, string> = {},
  options: CompilePolicyOptions = {},
): CompiledPolicy {
  const program: PolicyProgram =
    parsePolicy(source);

  const facts: string[] = [];
  const releases: CompiledPolicy["releases"] = [];
  const custodyDeclarations:
    CompiledPolicy["custodyDeclarations"] = [];

  const releaseKeys = new Set<string>();

  let defaultMode: WritingMode | undefined;

  for (const protocol of program.protocols) {
    const viewer = checkedName(
      protocol.name,
      protocol.line
    );
    if (options.knownPeople && !options.knownPeople.has(viewer)) {
      throw new Error(`Line ${protocol.line}: unknown person "${viewer}" in protocol`);
    }

    const protocolIdentity = identityMap[viewer] ?? viewer;
    // protocol/1 declares a principal only; permissions below carry access.
    facts.push(`protocol(${prologAtom(protocolIdentity)}).`);
    const beneficiary = new Beneficiary(protocolIdentity, viewer, viewer);
    const domainProtocol = new DomainProtocol(
      `policy:${protocolIdentity}`,
      beneficiary.id,
      protocol.name,
    );
    beneficiary.assignProtocol(domainProtocol);

    for (const statement of protocol.statements) {
      if (statement.type === "see") {
        if (
          statement.by === "mentions" &&
          options.knownPeople &&
          !options.knownPeople.has(statement.value)
        ) {
          throw new Error(
            `Line ${statement.line}: unknown person "${statement.value}" in mention condition`
          );
        }

        const action = statement.kind;

        for (const entry of entries) {
          const values = statement.by === "mentions"
            ? entry.people ?? []
            : entry.tags ?? [];

          if (!values.includes(statement.value)) {
            continue;
          }

          const domainGrant = new Grant(
            `${protocolIdentity}:${entry.entryId}:${statement.line}:${statement.allow ? "allow" : "deny"}`,
            action,
            {
              type: statement.by === "mentions" ? "mentioning" : "tagged",
              value: statement.value,
            },
            statement.allow ? "allow" : "deny",
          );
          domainProtocol.addGrant(domainGrant);
          const predicate = domainGrant.isAllow() ? "grant" : "deny";
          const fact = `${predicate}(${prologAtom(protocolIdentity)},${prologAtom(entry.entryId)},${action}).`;

          if (!facts.includes(fact)) {
            facts.push(fact);
          }
        }
      }

      if (statement.type === "release") {
        const id = getLetterReleaseId(statement.title);
        const key = `${id}:${statement.to}`;

        if (releaseKeys.has(key)) {
          throw new Error(
            `Line ${statement.line}: duplicate release`
          );
        }

        releaseKeys.add(key);

        // Release dates are quoted atoms so ISO hyphens remain a single value.
        facts.push(`letter_release(${prologAtom(id)},${prologAtom(identityMap[statement.to] ?? statement.to)},${prologAtom(statement.on)}).`);

        releases.push({
          id,
          to: statement.to,
          title: statement.title,
          date: statement.on,
        });
      }

      if (statement.type === "custody") {
        const recipient = checkedName(
          statement.to,
          statement.line
        );
        if (options.knownPeople && !options.knownPeople.has(recipient)) {
          throw new Error(`Line ${statement.line}: unknown person "${recipient}" in custody transfer`);
        }

        const recipientIdentity = identityMap[recipient] ?? recipient;
        if (statement.condition) {
          const condition = statement.condition.kind.replace(/-/g, "_");
          facts.push(`custody_transfer_if(${prologAtom(recipientIdentity)},${condition},${statement.condition.days}).`);
        } else {
          facts.push(`custody_transfer(${prologAtom(recipientIdentity)}).`);
        }

        custodyDeclarations.push({
          to: recipient,
          ...(statement.condition ? { condition: statement.condition } : {}),
        });
      }

      if (statement.type === "mode") {
        if (
          defaultMode &&
          defaultMode !== statement.mode
        ) {
          throw new Error(
            `Line ${statement.line}: conflicting writing modes`
          );
        }

        defaultMode = statement.mode;
      }
    }
  }

  // The writing mode is policy-wide; identical declarations collapse to one
  // fact, while conflicting declarations above are rejected.
  facts.push(`default_writing_mode(${defaultMode ?? "verbatim"}).`);

  return {
    schemaVersion: 1,
    facts,
    releases,
    custodyDeclarations,
    defaultMode: defaultMode ?? "verbatim",
  };
}
