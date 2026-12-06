import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => ({
  Injectable: () => (t: any) => t,
  Inject: () => () => undefined,
  NotFoundException: class extends Error {},
  ForbiddenException: class extends Error {},
  ConflictException: class extends Error {
    constructor(public response: any) { super(response?.message ?? "Conflict"); }
  },
}));
jest.mock("../../src/diary/entry-hash", () => ({
  calculateEntryHash: jest.fn(() => "HASH"),
}));
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { calculateEntryHash } from "../../src/diary/entry-hash";
import { DiaryService } from "../../src/diary/diary.service";

const hash: any = calculateEntryHash;

const mockTx: any = { get: jest.fn(), update: jest.fn(), create: jest.fn(), set: jest.fn() };
const mockQ: any = {};
for (const m of ["doc", "collection", "where", "orderBy", "limit"]) mockQ[m] = jest.fn(() => mockQ);
mockQ.get = jest.fn();
mockQ.id = "activity1";

const mockDb: any = {
  collection: jest.fn(() => mockQ),
  doc: jest.fn(() => mockQ),
  runTransaction: (fn: any) => fn(mockTx),
};

const service = () => {
  const s: any = new DiaryService(undefined as any, undefined as any, undefined as any);
  Object.defineProperty(s, "db", { value: mockDb, configurable: true, writable: true });
  return s as DiaryService;
};

const draft = {
  ownerUid: "alice",
  isDraft: true,
  entryType: "DIARYENTRY",
  title: "t",
  originalText: "hello",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTx.get.mockReset();
  hash.mockReturnValue("HASH");
  mockQ.get.mockResolvedValue({ exists: false, data: () => undefined });
});

const refs = () => ({
  entry: { exists: true, data: () => ({ ...draft }) },
  owner: { exists: true, data: () => ({ lastSeq: 5 }) },
  last: { empty: false, docs: [{ data: () => ({ entryHash: "PREV", sequence: 5 }) }] },
});

describe("publishDraft", () => {
  it("throws Forbidden when the requester is not the owner", async () => {
    await expect(service().publishDraft("bob", "alice", "e1"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("publishes a draft and links the chain", async () => {
    const r = refs();
    mockTx.get
      .mockResolvedValueOnce(r.entry)
      .mockResolvedValueOnce(r.owner)
      .mockResolvedValueOnce(r.last);

    const result = await service().publishDraft("alice", "alice", "e1");

    expect(result).toMatchObject({ entryId: "e1", previousHash: "PREV", entryHash: "HASH", sequence: 6 });
    expect(mockTx.update).toHaveBeenCalledWith(mockQ, expect.objectContaining({
      isDraft: false, sequence: 6, previousHash: "PREV", entryHash: "HASH",
    }));
    expect(mockTx.set).toHaveBeenCalledWith(mockQ, { lastSeq: 6, lastHash: "HASH" }, { merge: true });
    expect(mockTx.create).not.toHaveBeenCalled();
  });

  it("uses GENESIS when there is no prior entry", async () => {
    const r = refs();
    r.last.empty = true;
    mockTx.get
      .mockResolvedValueOnce(r.entry)
      .mockResolvedValueOnce(r.owner)
      .mockResolvedValueOnce(r.last);

    const result = await service().publishDraft("alice", "alice", "e1");
    expect(result.previousHash).toBe("GENESIS");
    expect(result.sequence).toBe(6);
  });

  it("creates an activity record for a letter entry", async () => {
    const r = refs();
    r.entry.data = () => ({ ...draft, entryType: "LETTERENTRY" });
    mockTx.get
      .mockResolvedValueOnce(r.entry)
      .mockResolvedValueOnce(r.owner)
      .mockResolvedValueOnce(r.last);

    await service().publishDraft("alice", "alice", "e1");
    expect(mockTx.create).toHaveBeenCalledTimes(1);
    expect(mockTx.create.mock.calls[0][1]).toMatchObject({ action: "futureMessagePublished", actorUid: "alice" });
  });

  it("throws NotFound when the draft does not exist", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: false });
    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("throws NotFound when the entry belongs to someone else", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: true, data: () => ({ ...draft, ownerUid: "someoneElse" }) });
    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("throws Conflict when the entry is already published", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: true, data: () => ({ ...draft, isDraft: false }) });
    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("detects a competing publish after a transaction failure", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ ...draft }) })
      .mockResolvedValueOnce({ exists: true, data: () => ({ lastSeq: 5 }) })
      .mockResolvedValueOnce({ empty: true });
    mockTx.update.mockImplementation(() => { throw new Error("stale transaction"); });
    mockQ.get.mockResolvedValueOnce({ exists: true, data: () => ({ ownerUid: "alice", isDraft: false }) });

    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("rethrows unrelated errors after a transaction failure", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ ...draft }) })
      .mockResolvedValueOnce({ exists: true, data: () => ({ lastSeq: 5 }) })
      .mockResolvedValueOnce({ empty: true });
    mockTx.update.mockImplementation(() => { throw new Error("network down"); });
    mockQ.get.mockResolvedValueOnce({ exists: false });

    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toThrow("network down");
  });
});

