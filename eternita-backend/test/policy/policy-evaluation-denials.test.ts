import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => ({
  Injectable: () => (t: any) => t,
  Inject: () => () => undefined,
}));
jest.mock("../../src/policy/policy-storage.service", () => ({ PolicyStorageService: class {} }));
jest.mock("../../src/policy/prolog-evaluator", () => ({ evaluatePolicy: jest.fn() }));
jest.mock("../../src/policy/compiler", () => ({ compilePolicy: jest.fn() }));
jest.mock("../../src/policy/letter-release", () => ({
  evaluateLetterRelease: jest.fn(),
  getScheduledLetterRelease: jest.fn(),
}));
jest.mock("../../src/diary/release-date", () => ({ isReleaseDateReached: jest.fn() }));
jest.mock("../../src/diary/letter-release-date", () => ({
  isLetterReleaseDateReached: jest.fn(),
  LETTER_RELEASE_CLOCK: "CLOCK",
}));

import { PolicyEvaluationService } from "../../src/policy/policy-evaluation.service";
import { evaluatePolicy } from "../../src/policy/prolog-evaluator";
import { compilePolicy } from "../../src/policy/compiler";
import { evaluateLetterRelease, getScheduledLetterRelease } from "../../src/policy/letter-release";
import { isReleaseDateReached } from "../../src/diary/release-date";
import { isLetterReleaseDateReached } from "../../src/diary/letter-release-date";

const evalPolicy: any = evaluatePolicy;
const compile: any = compilePolicy;
const letterRelease: any = evaluateLetterRelease;
const scheduledRelease: any = getScheduledLetterRelease;
const dateReached: any = isReleaseDateReached;
const letterDateReached: any = isLetterReleaseDateReached;

const storage: any = {
  getActivePolicy: jest.fn(),
  getLatestFrozenPolicy: jest.fn(),
  getPolicyIdentityMap: jest.fn(),
};
const service = () => new PolicyEvaluationService(storage, () => new Date("2026-01-01"));

const base = { requesterUid: "bob", ownerUid: "alice", entryId: "e1", requestedAccess: "full" as const };
const policy = { policyId: "p1", policyText: "text", compiledFacts: ["fact(a)."] };

beforeEach(() => {
  jest.resetAllMocks();
  dateReached.mockReturnValue(true);
  letterDateReached.mockReturnValue(true);
  storage.getActivePolicy.mockResolvedValue(policy);
  storage.getLatestFrozenPolicy.mockResolvedValue(null);
  storage.getPolicyIdentityMap.mockResolvedValue({});
  evalPolicy.mockResolvedValue({ allowed: true });
});

describe("evaluateAccess denials", () => {
  it("provides the active owner policy text for model instructions", async () => {
    await expect(service().getPolicyTextForPrompt("alice")).resolves.toBe("text");
    expect(storage.getActivePolicy).toHaveBeenCalledWith("alice");
    expect(storage.getLatestFrozenPolicy).not.toHaveBeenCalled();
  });

  it("uses a frozen owner policy for instructions only when the caller is released", async () => {
    storage.getActivePolicy.mockResolvedValue(null);
    storage.getLatestFrozenPolicy.mockResolvedValue(policy);
    await expect(service().getPolicyTextForPrompt("alice", true)).resolves.toBe("text");
    expect(storage.getLatestFrozenPolicy).toHaveBeenCalledWith("alice");
  });

  it("denies a non-letter before its release date", async () => {
    dateReached.mockReturnValue(false);
    const r = await service().evaluateAccess({ ...base, releaseDate: "2099-01-01" });
    expect(r).toEqual({ allowed: false, reason: "Entry is not available yet." });
    expect(storage.getActivePolicy).not.toHaveBeenCalled();
  });

  it("denies when no policy exists", async () => {
    storage.getActivePolicy.mockResolvedValue(null);
    const r = await service().evaluateAccess(base);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("No active policy");
  });

  it("does not use a frozen policy unless allowed", async () => {
    storage.getActivePolicy.mockResolvedValue(null);
    await service().evaluateAccess(base);
    expect(storage.getLatestFrozenPolicy).not.toHaveBeenCalled();
  });

  it("falls back to a frozen policy when allowed", async () => {
    storage.getActivePolicy.mockResolvedValue(null);
    storage.getLatestFrozenPolicy.mockResolvedValue(policy);
    const r = await service().evaluateAccess({ ...base, allowFrozenPolicy: true });
    expect(r.allowed).toBe(true);
  });

  it("denies a letter whose policy has no text", async () => {
    storage.getActivePolicy.mockResolvedValue({ policyId: "p1" });
    const r = await service().evaluateAccess({ ...base, entryType: "LETTERENTRY" });
    expect(r.reason).toBe("Access could not be evaluated.");
  });

  it("denies a letter for the wrong recipient", async () => {
    compile.mockReturnValue({ facts: [], releases: [] });
    scheduledRelease.mockReturnValue({ kind: "wrong-recipient" });
    const r = await service().evaluateAccess({
      ...base, entryType: "LETTERENTRY", entry: { entryId: "e1", title: "t" },
    });
    expect(r.reason).toBe("Letter is not available to this person.");
  });

  it("denies a letter before its release date", async () => {
    scheduledRelease.mockReturnValue({ kind: "not-scheduled" });
    letterDateReached.mockReturnValue(false);
    const r = await service().evaluateAccess({ ...base, entryType: "LETTERENTRY" });
    expect(r.reason).toBe("Letter is not available yet.");
  });

  it("denies a regular entry when the scheduled release is denied", async () => {
    compile.mockReturnValue({ facts: [], releases: [] });
    letterRelease.mockReturnValue({ kind: "denied", reason: "Not yet." });
    const r = await service().evaluateAccess({ ...base, entry: { entryId: "e1" } });
    expect(r).toEqual({ allowed: false, reason: "Not yet." });
  });

  it("adds a full grant fact when a scheduled release has passed", async () => {
    compile.mockReturnValue({ facts: [], releases: [] });
    letterRelease.mockReturnValue({ kind: "released" });
    await service().evaluateAccess({ ...base, entry: { entryId: "e1" } });
    expect(evalPolicy.mock.calls[0][0].facts).toContain("grant(bob,e1,full).");
  });

  it("quotes requester ids that are not plain atoms", async () => {
    await service().evaluateAccess({ ...base, requesterUid: "Bob's-ID" });
    expect(evalPolicy.mock.calls[0][0].query).toContain("'Bob''s-ID'");
  });

  it("denies when the evaluator reports an error", async () => {
    evalPolicy.mockResolvedValue({ allowed: true, error: "boom" });
    const r = await service().evaluateAccess(base);
    expect(r).toEqual({ allowed: false, reason: "Access could not be evaluated." });
  });

  it("denies by policy when the evaluator says no", async () => {
    evalPolicy.mockResolvedValue({ allowed: false });
    const r = await service().evaluateAccess(base);
    expect(r.reason).toBe("Access denied by policy.");
  });

  it("fails closed when the evaluator throws", async () => {
    evalPolicy.mockRejectedValue(new Error("crash"));
    const r = await service().evaluateAccess(base);
    expect(r).toEqual({ allowed: false, reason: "Access could not be evaluated." });
  });
});

describe("evaluatePreReleaseLetter", () => {
  const req = {
    requesterUid: "bob", ownerUid: "alice",
    entry: { entryId: "e1", title: "t", releaseDate: "2027-01-01" },
  };
  beforeEach(() => {
    compile.mockReturnValue({ facts: ["f."], releases: [] });
    scheduledRelease.mockReturnValue({ kind: "scheduled", date: "2027-06-01" });
    letterDateReached.mockReturnValue(false);
  });

  it("denies when there is no policy text", async () => {
    storage.getActivePolicy.mockResolvedValue(null);
    expect(await service().evaluatePreReleaseLetter(req)).toEqual({ allowed: false });
  });

  it("denies when the letter is not scheduled for this requester", async () => {
    scheduledRelease.mockReturnValue({ kind: "not-scheduled" });
    expect(await service().evaluatePreReleaseLetter(req)).toEqual({ allowed: false });
  });

  it("denies when policy does not grant existence", async () => {
    evalPolicy.mockResolvedValue({ allowed: false });
    expect(await service().evaluatePreReleaseLetter(req)).toEqual({ allowed: false });
  });

  it("denies when the release date has already passed", async () => {
    letterDateReached.mockReturnValue(true);
    expect(await service().evaluatePreReleaseLetter(req)).toEqual({ allowed: false });
  });

  it("discloses the later of the item and scheduled dates", async () => {
    expect(await service().evaluatePreReleaseLetter(req))
      .toEqual({ allowed: true, releaseDate: "2027-06-01" });
  });

  it("fails closed on error", async () => {
    storage.getActivePolicy.mockRejectedValue(new Error("db"));
    expect(await service().evaluatePreReleaseLetter(req)).toEqual({ allowed: false });
  });
});