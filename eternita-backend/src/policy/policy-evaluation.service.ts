import { Inject, Injectable } from "@nestjs/common";
import { PolicyStorageService } from "./policy-storage.service";
import { evaluatePolicy } from "./prolog-evaluator";
import { compilePolicy } from "./compiler";
import { evaluateLetterRelease, getScheduledLetterRelease } from "./letter-release";
import { isReleaseDateReached } from "../diary/release-date";
import { isLetterReleaseDateReached, LETTER_RELEASE_CLOCK } from "../diary/letter-release-date";

export type AccessLevel = "existence" | "summary" | "full";

export interface AccessRequest {
  requesterUid: string;
  ownerUid: string;
  entryId: string;
  requestedAccess: AccessLevel;
  releaseDate?: string;
  entryType?: "LETTERENTRY" | "LETTEROFWISHES" | "FINALWISHES";
  entry?: {
    entryId: string;
    title?: string;
    people?: string[];
    tags?: string[];
  };
  allowFrozenPolicy?: boolean;
}

export interface AccessDecision {
  allowed: boolean;
  reason: string;
}

export interface PreReleaseLetterRequest {
  requesterUid: string;
  ownerUid: string;
  entry: {
    entryId: string;
    title: string;
    releaseDate: string;
    people?: string[];
    tags?: string[];
  };
  allowFrozenPolicy?: boolean;
}

@Injectable()
export class PolicyEvaluationService {
  constructor(
    private readonly policyStorage: PolicyStorageService,
    @Inject(LETTER_RELEASE_CLOCK) private readonly clock: () => Date = () => new Date(),
  ) {}

  async getPolicyTextForPrompt(ownerUid: string, allowFrozenPolicy = false): Promise<string | undefined> {
    const activePolicy = await this.policyStorage.getActivePolicy(ownerUid);
    const policy = activePolicy ?? (allowFrozenPolicy
      ? await this.policyStorage.getLatestFrozenPolicy(ownerUid)
      : null);
    const policyText = (policy as { policyText?: unknown } | null)?.policyText;
    return typeof policyText === "string" ? policyText : undefined;
  }

  async evaluateAccess(
    request: AccessRequest,
  ): Promise<AccessDecision> {
    const isLetter = request.entryType === "LETTERENTRY" || request.entryType === "LETTEROFWISHES";
    const isFinalWishes = request.entryType === "FINALWISHES";
    if (!isLetter && !isFinalWishes && !isReleaseDateReached(request.releaseDate)) {
      return {
        allowed: false,
        reason: "Entry is not available yet.",
      };
    }

    const policy = await this.policyStorage.getActivePolicy(
      request.ownerUid,
    );
    const effectivePolicy = policy ?? (request.allowFrozenPolicy
      ? await this.policyStorage.getLatestFrozenPolicy(request.ownerUid)
      : null);

    if (!effectivePolicy) {
      return {
        allowed: false,
        reason: "No active policy is available for this owner.",
      };
    }

    try {
      const storedPolicy = effectivePolicy as typeof effectivePolicy & {
        policyText?: string;
        compiledFacts?: string[];
      };
      if (isLetter && typeof storedPolicy.policyText !== "string") {
        return { allowed: false, reason: "Access could not be evaluated." };
      }
      const identityMap = typeof storedPolicy.policyText === "string"
        ? await this.getIdentityMap(request.ownerUid, storedPolicy.policyText)
        : {};
      const compiled = request.entry && typeof storedPolicy.policyText === "string"
        ? compilePolicy(storedPolicy.policyText, [request.entry], identityMap)
        : undefined;
      const facts = compiled?.facts ?? (storedPolicy.compiledFacts ?? []);

      const atom = (value: string) =>
        /^[a-z][a-zA-Z0-9_]*$/.test(value)
          ? value
          : `'${value.replace(/'/g, "''")}'`;

      if (isLetter) {
        const scheduled = compiled
          ? getScheduledLetterRelease(
            compiled.releases,
            request.entry?.title,
            request.requesterUid,
            identityMap,
          )
          : { kind: "not-scheduled" as const };
        if (scheduled.kind === "wrong-recipient") {
          return { allowed: false, reason: "Letter is not available to this person." };
        }
        if (!isLetterReleaseDateReached(
          request.releaseDate,
          scheduled.kind === "scheduled" ? scheduled.date : undefined,
          this.clock,
        )) {
          return { allowed: false, reason: "Letter is not available yet." };
        }
      } else if (compiled && !isFinalWishes) {
        // Existing regular-entry scheduled release semantics remain unchanged.
        const releaseDecision = evaluateLetterRelease(
          compiled.releases,
          request.entry?.title,
          request.requesterUid,
          identityMap,
        );
        if (releaseDecision.kind === "denied") {
          return { allowed: false, reason: releaseDecision.reason };
        }
        if (releaseDecision.kind === "released") {
          facts.push(`grant(${atom(request.requesterUid)},${atom(request.entryId)},full).`);
        }
      }

      const result = await evaluatePolicy({
        facts: facts.join("\n"),
        query: `access_allowed(${atom(request.requesterUid)}, ${atom(request.entryId)}, ${request.requestedAccess}).`,
      });

      if (result.error) {
        return {
          allowed: false,
          reason: "Access could not be evaluated.",
        };
      }

      return {
        allowed: result.allowed,
        reason: result.allowed
          ? "Access granted by policy."
          : "Access denied by policy.",
      };
    } catch {
      return {
        allowed: false,
        reason: "Access could not be evaluated.",
      };
    }
  }

  /**
   * Checks only whether the current policy explicitly permits existence access
   * to a scheduled letter. This is used to decide whether its opening date may
   * be disclosed; it never returns letter content or treats the schedule as an
   * access grant.
   */
  async evaluatePreReleaseLetter(
    request: PreReleaseLetterRequest,
  ): Promise<{ allowed: boolean; releaseDate?: string }> {
    try {
      const policy = await this.policyStorage.getActivePolicy(request.ownerUid);
      const effectivePolicy = policy ?? (request.allowFrozenPolicy
        ? await this.policyStorage.getLatestFrozenPolicy(request.ownerUid)
        : null);
      const policyText = (effectivePolicy as { policyText?: string } | null)?.policyText;
      if (typeof policyText !== "string") return { allowed: false };

      const identityMap = await this.getIdentityMap(request.ownerUid, policyText);
      const compiled = compilePolicy(policyText, [request.entry], identityMap);
      const scheduled = getScheduledLetterRelease(
        compiled.releases,
        request.entry.title,
        request.requesterUid,
        identityMap,
      );
      if (scheduled.kind !== "scheduled") return { allowed: false };

      const atom = (value: string) => /^[a-z][a-zA-Z0-9_]*$/.test(value)
        ? value
        : `'${value.replace(/'/g, "''")}'`;
      const decision = await evaluatePolicy({
        facts: compiled.facts.join("\n"),
        query: `access_allowed(${atom(request.requesterUid)}, ${atom(request.entry.entryId)}, existence).`,
      });
      if (decision.error || !decision.allowed) return { allowed: false };

      const itemDate = request.entry.releaseDate;
      const effectiveReleaseDate = itemDate > scheduled.date ? itemDate : scheduled.date;
      if (isLetterReleaseDateReached(itemDate, scheduled.date, this.clock)) {
        return { allowed: false };
      }
      return { allowed: true, releaseDate: effectiveReleaseDate };
    } catch {
      return { allowed: false };
    }
  }

  private async getIdentityMap(ownerUid: string, policyText: string): Promise<Record<string, string>> {
    const storage = this.policyStorage as PolicyStorageService & {
      getPolicyIdentityMap?: (ownerUid: string, policyText: string) => Promise<Record<string, string>>;
    };
    return storage.getPolicyIdentityMap
      ? storage.getPolicyIdentityMap(ownerUid, policyText)
      : {};
  }
}
