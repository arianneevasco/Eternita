import { describe, expect, it, jest } from "@jest/globals";
jest.mock("@nestjs/common", () => {
  const decorator = () => () => undefined;
  class TestException extends Error {}
  return { Inject: decorator, Injectable: decorator, Optional: decorator, ConflictException: TestException, NotFoundException: TestException };
});
import { PolicyEvaluationService } from "../../src/policy/policy-evaluation.service";
import { compilePolicy } from "../../src/policy/compiler";

const scheduleOnly = `protocol recipient:\n  release letter Letter to recipient when date 2040-05-02`;
const explicitAllow = `${scheduleOnly}\n  may read full of entries tagged family`;

function makeService(policyText: string, clock: () => Date) {
  const storage = {
    getActivePolicy: jest.fn(async () => ({ policyText, compiledFacts: [] })),
    getLatestFrozenPolicy: jest.fn(async () => null),
    getPolicyIdentityMap: jest.fn(async () => ({ recipient: "recipient-uid" })),
  };
  return new PolicyEvaluationService(storage as any, clock);
}

describe("letter subtype policy date gates", () => {
  it("does not treat a scheduled date alone as an allow", async () => {
    const service = makeService(scheduleOnly, () => new Date("2040-05-02T16:00:00.000Z"));
    const decision = await service.evaluateAccess({
      requesterUid: "recipient-uid", ownerUid: "owner", entryId: "letter_entry", requestedAccess: "full",
      entryType: "LETTERENTRY", releaseDate: "2040-05-01", entry: { entryId: "letter_entry", title: "Letter", tags: [] },
    });
    expect(decision.allowed).toBe(false);
  });

  it("requires both dates and an explicit policy allow", async () => {
    expect(() => compilePolicy(explicitAllow, [{ entryId: "letter_entry", tags: ["family"] }], { recipient: "recipient-uid" })).not.toThrow();
    const beforePolicyDate = makeService(explicitAllow, () => new Date("2040-05-01T15:59:59.999Z"));
    const before = await beforePolicyDate.evaluateAccess({
      requesterUid: "recipient-uid", ownerUid: "owner", entryId: "letter_entry", requestedAccess: "full",
      entryType: "LETTERENTRY", releaseDate: "2040-05-01", entry: { entryId: "letter_entry", title: "Letter", tags: ["family"] },
    });
    expect(before.allowed).toBe(false);

    const afterPolicyDate = makeService(explicitAllow, () => new Date("2040-05-02T16:00:00.000Z"));
    const after = await afterPolicyDate.evaluateAccess({
      requesterUid: "recipient-uid", ownerUid: "owner", entryId: "letter_entry", requestedAccess: "full",
      entryType: "LETTERENTRY", releaseDate: "2040-05-01", entry: { entryId: "letter_entry", title: "Letter", tags: ["family"] },
    });
    expect(after).toEqual({ allowed: true, reason: "Access granted by policy." });
  });

  it.each(["LETTERENTRY", "LETTEROFWISHES"] as const)("keeps deny over allow for %s", async (entryType) => {
    const denyPolicy = `${explicitAllow}\n  may not read full of entries tagged family`;
    const service = makeService(denyPolicy, () => new Date("2040-05-02T16:00:00.000Z"));
    const decision = await service.evaluateAccess({
      requesterUid: "recipient-uid", ownerUid: "owner", entryId: "letter_entry", requestedAccess: "full",
      entryType, releaseDate: "2040-05-01", entry: { entryId: "letter_entry", title: "Letter", tags: ["family"] },
    });
    expect(decision.allowed).toBe(false);
  });

  it("uses the frozen policy for Final Wishes without a scheduled release date", async () => {
    const service = makeService("protocol recipient:\n  may read full of entries tagged family", () => new Date("2040-05-02T16:00:00.000Z"));
    const decision = await service.evaluateAccess({
      requesterUid: "recipient-uid",
      ownerUid: "owner",
      entryId: "final-wishes",
      requestedAccess: "full",
      entryType: "FINALWISHES",
      allowFrozenPolicy: true,
      entry: { entryId: "final-wishes", title: "Final wishes", tags: ["family"] },
    });

    expect(decision).toEqual({ allowed: true, reason: "Access granted by policy." });
  });
});
