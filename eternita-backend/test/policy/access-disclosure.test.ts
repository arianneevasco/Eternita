import { describe, expect, it, jest } from "@jest/globals";
import { AccessDenied } from "../../src/common/access-denied";
jest.mock("@nestjs/common", () => {
  const decorator = () => () => undefined;
  class TestException extends Error {}
  return {
    Inject: decorator,
    Injectable: decorator,
    Optional: decorator,
    ConflictException: TestException,
    ForbiddenException: TestException,
    NotFoundException: TestException,
  };
});
import { DiaryService } from "../../src/diary/diary.service";
import { PolicyEvaluationService } from "../../src/policy/policy-evaluation.service";

describe("policy-controlled entry text disclosure", () => {
  it.each([
    ["full", true],
    ["existence", false],
    ["summary", false],
    ["denied", false],
  ] as const)("%s grant exposes text: %s", async (grant, exposesText) => {
    const policyText = grant === "denied"
      ? "protocol recipient:\n  may not read full of entries tagged family"
      : `protocol recipient:\n  may read ${grant} of entries tagged family`;
    const policyEvaluation = new PolicyEvaluationService({
      getActivePolicy: async () => ({ policyText }),
      getPolicyIdentityMap: async () => ({}),
      getLatestFrozenPolicy: async () => null,
    } as any);
    const diary = new DiaryService(policyEvaluation, {
      getLegacyGrantState: async () => ({ active: true, released: false }),
    } as any, { assertFirestoreChainValid: async () => undefined });
    diary.getEntry = async () => ({
      entryId: "entry_1",
      title: "Family entry",
      summary: "A short summary.",
      originalText: "PRIVATE FULL ENTRY TEXT",
      tags: ["family"],
      people: [],
      releaseDate: "2000-01-01",
    });

    if (exposesText) {
      const response = await diary.getEntryForViewer("recipient", "owner", "entry_1", "full");
      expect("content" in response).toBe(true);
      expect(response).toMatchObject({ content: "PRIVATE FULL ENTRY TEXT" });
    } else {
      await expect(
        diary.getEntryForViewer("recipient", "owner", "entry_1", "full"),
      ).rejects.toBeInstanceOf(AccessDenied);
    }
  });
});
