import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => ({
  Injectable: () => (target: any) => target,
  Inject: () => () => undefined,
  ConflictException: class extends Error {},
  ForbiddenException: class extends Error {},
  NotFoundException: class extends Error {},
}));

jest.mock("../../src/diary/chain-integrity", () => ({
  CHAIN_INTEGRITY: "CHAIN_INTEGRITY",
  verifyFirestoreChain: jest.fn(),
}));

jest.mock("../../src/config/firebase", () => ({
  getDb: () => ({}),
}));

jest.mock("../../src/policy/policy-evaluation.service", () => ({
  PolicyEvaluationService: class {},
}));

jest.mock("../../src/policy/policy-storage.service", () => ({
  PolicyStorageService: class {},
}));

jest.mock("../../src/legacy/legacy.service", () => ({
  LegacyService: class {},
}));

import { DiaryService } from "../../src/diary/diary.service";
import { AccessDenied } from "../../src/common/access-denied";
import { ForbiddenException } from "@nestjs/common";
import { verifyFirestoreChain } from "../../src/diary/chain-integrity";

const policyEvaluation: any = { evaluateAccess: jest.fn() };
const legacyService: any = {
  getLegacyGrantState: jest.fn(),
  getActiveLegacyGrant: jest.fn(),
};
const chainIntegrity: any = { assertFirestoreChainValid: jest.fn() };

function makeService() {
  return new DiaryService(
    policyEvaluation as any,
    legacyService as any,
    chainIntegrity as any,
    () => new Date("2026-01-01T00:00:00.000Z"),
    {} as any,
  );
}

function entry(overrides: Record<string, any> = {}) {
  return {
    entryId: "e1",
    ownerUid: "owner",
    entryType: "DIARYENTRY",
    isDraft: false,
    isHidden: false,
    releaseDate: undefined,
    ...overrides,
  };
}

async function expectDenied(e: Record<string, any>, requester = "recipient") {
  const service = makeService();
  (service as any).getEntry = jest.fn(async () => e);
  await expect(
    (service as any).getEntryForViewer(requester, "owner", "e1", "full"),
  ).rejects.toBeInstanceOf(AccessDenied);
}

beforeEach(() => {
  jest.clearAllMocks();
  chainIntegrity.assertFirestoreChainValid.mockResolvedValue(undefined as never);
  legacyService.getLegacyGrantState.mockResolvedValue({ active: true, released: false });
});

describe("getEntryForViewer denials", () => {
  it("denies a missing entry", async () => {
    const service = makeService();
    (service as any).getEntry = jest.fn(async () => null);
    await expect(
      (service as any).getEntryForViewer("recipient", "owner", "e1", "full"),
    ).rejects.toBeInstanceOf(AccessDenied);
  });

  it("denies a hidden entry to a non-owner", async () => {
    await expectDenied(entry({ isHidden: true }));
  });

  it("denies a letter to the wrong recipient", async () => {
    await expectDenied(entry({ entryType: "LETTERENTRY", recipientId: "someone-else" }));
  });

  it("denies a draft letter to its recipient", async () => {
    await expectDenied(entry({ entryType: "LETTERENTRY", recipientId: "recipient", isDraft: true }));
  });

  it("denies an entry with no active legacy grant", async () => {
    legacyService.getLegacyGrantState.mockResolvedValue({ active: false, released: false });
    await expectDenied(entry());
  });

  it("denies a diary entry before its release date", async () => {
    await expectDenied(entry({ releaseDate: "2099-01-01" }));
  });

  it("allows a visible released diary entry through to policy evaluation", async () => {
    const service = makeService();
    (service as any).getEntry = jest.fn(async () => entry());
    policyEvaluation.evaluateAccess.mockResolvedValue({
      allowed: true,
      reason: "allowed",
      accessLevel: "full",
    });
    await (service as any).getEntryForViewer("recipient", "owner", "e1", "full");
    expect(policyEvaluation.evaluateAccess).toHaveBeenCalled();
  });

  it("returns existence-only access without entry content", async () => {
    const service = makeService();
    (service as any).getEntry = jest.fn(async () => entry({ title: "Private", finalText: "secret" }));

    await expect((service as any).getEntryForViewer("owner", "owner", "e1", "existence"))
      .resolves.toEqual({ accessGranted: true, exists: true });
  });

  it("returns only the summary at summary access level", async () => {
    const service = makeService();
    (service as any).getEntry = jest.fn(async () => entry({ summary: "A short summary", finalText: "secret" }));

    await expect((service as any).getEntryForViewer("owner", "owner", "e1", "summary"))
      .resolves.toEqual({ accessGranted: true, summary: "A short summary" });
  });
});

describe("verifyChain", () => {
  it("delegates chain verification for the owner", async () => {
    (verifyFirestoreChain as any).mockResolvedValue({ isValid: true });
    await expect(makeService().verifyChain("alice")).resolves.toEqual({ isValid: true });
    expect(verifyFirestoreChain).toHaveBeenCalledWith("alice");
  });
});

describe("owner-only guards", () => {
  it("rejects a non-owner edit", async () => {
    const service = makeService();
    await expect(
      (service as any).editEntry("someone-else", "owner", "e1", {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a non-owner favorite", async () => {
    const service = makeService();
    await expect(
      (service as any).setFavorite("someone-else", "owner", "e1", true),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a non-owner hide", async () => {
    const service = makeService();
    await expect(
      (service as any).hideEntry("someone-else", "owner", "e1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a non-owner publish", async () => {
    const service = makeService();
    await expect(
      (service as any).publishDraft("someone-else", "owner", "e1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
