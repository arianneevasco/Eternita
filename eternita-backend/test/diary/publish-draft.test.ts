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
mockQ.parent = mockQ;
mockQ.update = jest.fn();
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
  mockTx.update.mockReset();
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

const editDraft = {
  ...draft,
  currentVersion: 1,
  previousHash: "PREV",
  entryHash: "HASH",
};

describe("editEntry", () => {
  it("throws Forbidden when the requester is not the owner", async () => {
    await expect(service().editEntry("bob", "alice", "e1", { finalText: "x" } as any))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("throws NotFound when the entry does not exist", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    await expect(service().editEntry("alice", "alice", "e1", { finalText: "x" } as any))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("throws Conflict when the entry is already published", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: true, data: () => ({ ...editDraft, isDraft: false }) });
    await expect(service().editEntry("alice", "alice", "e1", { finalText: "x" } as any))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("creates a version snapshot and bumps the version for a diary draft", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: true, data: () => ({ ...editDraft }) });

    const result = await service().editEntry("alice", "alice", "e1", { originalText: "new text" } as any);

    expect(result).toMatchObject({ entryId: "e1", currentVersion: 2 });
    expect(mockTx.create).toHaveBeenCalledWith(mockQ, expect.objectContaining({
      entryId: "e1",
      version: 1,
      content: "hello",
      previousHash: "PREV",
      entryHash: "HASH",
    }));
    expect(mockTx.update).toHaveBeenCalledWith(mockQ, expect.objectContaining({
      finalText: "new text",
      currentVersion: 2,
    }));
  });

  it("throws Conflict for a duplicate letter title and recipient", async () => {
    const letter = { ...editDraft, entryType: "LETTERENTRY", title: "Letter", recipientId: "r1" };
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ ...letter }) })
      .mockResolvedValueOnce({ empty: false, docs: [{ id: "other", data: () => ({}) }] });

    await expect(service().editEntry("alice", "alice", "e1", { finalText: "x" } as any))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("creates an activity record for a letter edit without storing entry content", async () => {
    const letter = { ...editDraft, entryType: "LETTERENTRY", title: "Letter", recipientId: "r1" };
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ ...letter }) })
      .mockResolvedValueOnce({ empty: true, docs: [] });

    await service().editEntry("alice", "alice", "e1", { finalText: "new letter text" } as any);

    const activityCall = mockTx.create.mock.calls.find((call: any) => call[1]?.action === "futureMessageUpdated");
    expect(activityCall).toBeTruthy();
    expect(activityCall[1]).toMatchObject({ ownerUid: "alice", actorUid: "alice" });
    expect(JSON.stringify(activityCall[1])).not.toMatch(/new letter text|hello/);
  });
});

describe("createEntry", () => {
  it("creates a draft with GENESIS hash and no sequence", async () => {
    const result = await service().createEntry("alice", {
      title: "t",
      originalText: "hello",
    } as any);

    expect(result).toMatchObject({
      ownerUid: "alice",
      isDraft: true,
      previousHash: "GENESIS",
      entryHash: "GENESIS",
      currentVersion: 1,
    });
    expect(result.sequence).toBeUndefined();
    expect(result.publishedAt).toBeUndefined();
    expect(mockTx.create).toHaveBeenCalledTimes(1);
    expect(mockTx.set).not.toHaveBeenCalled();
  });

  it("creates a published entry linked to the previous chain entry", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ lastSeq: 5 }) })
      .mockResolvedValueOnce({ empty: false, docs: [{ data: () => ({ entryHash: "PREV", sequence: 5 }) }] });

    const result = await service().createEntry("alice", {
      title: "t",
      originalText: "hello",
      isDraft: false,
    } as any);

    expect(result).toMatchObject({
      isDraft: false,
      previousHash: "PREV",
      entryHash: "HASH",
      sequence: 6,
    });
    expect(result.publishedAt).toBeDefined();
    expect(mockTx.set).toHaveBeenCalledWith(mockQ, { lastSeq: 6, lastHash: "HASH" }, { merge: true });
  });

  it("throws Conflict for a duplicate letter title and recipient", async () => {
    mockTx.get
      .mockResolvedValueOnce({ docs: [{ id: "other" }] });

    await expect(service().createEntry("alice", {
      title: "Letter",
      originalText: "hello",
      entryType: "LETTERENTRY",
      recipientId: "r1",
    } as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it("creates an activity record for a letter without storing entry content", async () => {
    mockTx.get
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] });

    const result = await service().createEntry("alice", {
      title: "Letter",
      originalText: "private letter text",
      entryType: "LETTERENTRY",
      recipientId: "r1",
    } as any);

    const activityCall = mockTx.create.mock.calls.find(([, data]: [any, any]) => data?.action === "futureMessageCreated");
    expect(activityCall).toBeTruthy();
    expect(activityCall[1]).toMatchObject({ ownerUid: "alice", actorUid: "alice", recipientId: "r1" });
    expect(JSON.stringify(activityCall[1])).not.toMatch(/private letter text/);
  });
});

describe("setFavorite and hideEntry", () => {
  it("setFavorite throws Forbidden for a non-owner", async () => {
    await expect(service().setFavorite("bob", "alice", "e1", true))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("setFavorite throws NotFound when the entry does not exist", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    await expect(service().setFavorite("alice", "alice", "e1", true))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("setFavorite updates the entry and returns the new value", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, data: () => ({}) });

    const result = await service().setFavorite("alice", "alice", "e1", true);

    expect(result).toEqual({ entryId: "e1", isFavorite: true });
    expect(mockQ.update).toHaveBeenCalledWith(expect.objectContaining({ isFavorite: true }));
  });

  it("hideEntry throws Forbidden for a non-owner", async () => {
    await expect(service().hideEntry("bob", "alice", "e1"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("hideEntry throws NotFound when the entry does not exist", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    await expect(service().hideEntry("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("hideEntry updates a diary entry directly", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, data: () => ({ entryType: "DIARYENTRY" }) });

    const result = await service().hideEntry("alice", "alice", "e1");

    expect(result).toEqual({ entryId: "e1", isHidden: true });
    expect(mockQ.update).toHaveBeenCalledWith(expect.objectContaining({ isHidden: true }));
    expect(mockTx.create).not.toHaveBeenCalled();
  });

  it("hideEntry uses a transaction and writes an activity record for a letter", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, data: () => ({ entryType: "LETTERENTRY" }) });

    const result = await service().hideEntry("alice", "alice", "e1");

    expect(result).toEqual({ entryId: "e1", isHidden: true });
    expect(mockTx.update).toHaveBeenCalledWith(mockQ, expect.objectContaining({ isHidden: true }));
    const activityCall = mockTx.create.mock.calls.find(([, data]: any[]) => data?.action === "futureMessageHidden");
    expect(activityCall).toBeTruthy();
    expect(activityCall[1]).toMatchObject({ ownerUid: "alice", actorUid: "alice", entryId: "e1" });
  });
});

