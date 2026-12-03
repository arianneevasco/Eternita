import { describe, expect, it, jest } from "@jest/globals";
import { PolicyEvaluationService } from "../../src/policy/policy-evaluation.service";

const scheduleOnly = `protocol recipient:\n  release letter "Letter" to recipient on 2040-05-02`;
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
    const beforePolicyDate = makeService(explicitAllow, () => new Date("2040-05-02T15:59:59.999Z"));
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
    expect(after.allowed).toBe(true);
  });
});
