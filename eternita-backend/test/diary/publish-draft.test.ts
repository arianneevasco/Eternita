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
  calculateVersionedEntryHash: jest.fn(() => "HASH"),
  calculateHideTombstoneHash: jest.fn(() => "HASH"),
}));
jest.mock("../../src/diary/entry-visibility", () => ({
  getHiddenEntryIds: jest.fn(),
}));
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { calculateVersionedEntryHash, calculateHideTombstoneHash } from "../../src/diary/entry-hash";
import { getHiddenEntryIds } from "../../src/diary/entry-visibility";
import { DiaryService } from "../../src/diary/diary.service";
import { AccessDenied } from "../../src/common/access-denied";

const hash: any = calculateVersionedEntryHash;
const tombstoneHash: any = calculateHideTombstoneHash;
const hiddenIds: any = getHiddenEntryIds;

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

const mockPolicyEvaluation: any = { evaluateAccess: jest.fn() };
const mockLegacyService: any = { getLegacyGrantState: jest.fn(), getActiveLegacyGrant: jest.fn() };
const mockChainIntegrity: any = { assertFirestoreChainValid: jest.fn() };

const service = () => {
  const s: any = new DiaryService(
    mockPolicyEvaluation,
    mockLegacyService,
    mockChainIntegrity,
    () => new Date("2026-01-01T00:00:00.000Z"),
    {} as any,
  );
  Object.defineProperty(s, "db", { value: mockDb, configurable: true, writable: true });
  return s as DiaryService;
};

const draft = {
  ownerUid: "alice",
  isDraft: true,
  entryType: "DIARYENTRY",
  title: "t",
  originalText: "hello",
  entryDate: "2026-01-01",
  entryTime: "12:00",
  journal: "diary",
  mood: 3,
  people: [],
  tags: [],
  isFavorite: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockQ.get.mockReset();
  mockTx.get.mockReset();
  mockTx.get.mockResolvedValue({ exists: true, data: () => ({ lastSeq: 5, email: "alice@example.test", displayName: "Alice" }) });
  mockTx.update.mockReset();
  hash.mockReturnValue("HASH");
  tombstoneHash.mockReturnValue("HASH");
  hiddenIds.mockReset();
  hiddenIds.mockResolvedValue(new Set<string>());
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
    expect(mockTx.create).toHaveBeenCalledTimes(1);
    expect(mockTx.create.mock.calls[0][1]).toMatchObject({ action: "diaryEntryPublished", details: { entryId: "e1" } });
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

  it("throws Forbidden when the draft does not exist", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: false });
    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("throws Forbidden when the entry belongs to someone else", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: true, data: () => ({ ...draft, ownerUid: "someoneElse" }) });
    await expect(service().publishDraft("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(ForbiddenException);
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

  it("throws Forbidden when the entry does not exist", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    await expect(service().editEntry("alice", "alice", "e1", { finalText: "x" } as any))
      .rejects.toBeInstanceOf(ForbiddenException);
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
  const validEntryFields = {
    entryDate: "2026-01-01",
    entryTime: "12:00",
    journal: "diary",
    mood: 3,
    people: [],
    tags: [],
    isFavorite: false,
    isDraft: true,
  };

  it("creates a draft with GENESIS hash and no sequence", async () => {
    const result = await service().createEntry("alice", {
      ...validEntryFields,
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
    expect(mockTx.create).toHaveBeenCalledTimes(2);
    expect(mockTx.create.mock.calls[1][1]).toMatchObject({ action: "diaryEntryCreated", details: { entryId: expect.any(String) } });
    expect(mockTx.set).not.toHaveBeenCalled();
  });

  it("persists the review suggestion separately from the original text", async () => {
    const originalText = "  maria   visited  baguio .  ";
    const result = await service().createEntry("alice", {
      ...validEntryFields,
      title: "Review mode",
      originalText,
      writingMode: "review",
    });

    expect(result.originalText).toBe(originalText);
    expect(result.finalText).toBe(originalText);
    expect(result.suggestedText).toBe("Maria visited baguio.");
    expect(mockTx.create.mock.calls[0][1]).toMatchObject({
      originalText,
      finalText: originalText,
      suggestedText: "Maria visited baguio.",
    });
  });

  it("creates a published entry linked to the previous chain entry", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ lastSeq: 5 }) })
      .mockResolvedValueOnce({ empty: false, docs: [{ data: () => ({ entryHash: "PREV", sequence: 5 }) }] });

    const result = await service().createEntry("alice", {
      ...validEntryFields,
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
      .mockResolvedValueOnce({ exists: true, data: () => ({}) })
      .mockResolvedValueOnce({ docs: [{ id: "other" }] });

    await expect(service().createEntry("alice", {
      ...validEntryFields,
      title: "Letter",
      originalText: "hello",
      entryType: "LETTERENTRY",
      recipientId: "r1",
    } as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it("throws Conflict for a matching active Letter of Wishes recipient", async () => {
    const itemRef = { collection: () => ({ doc: () => mockQ }) };
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({}) })
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [{ ref: itemRef }] })
      .mockResolvedValueOnce({ exists: true, data: () => ({ active: true }) });

    await expect(service().createEntry("alice", {
      ...validEntryFields,
      title: "Letter",
      originalText: "hello",
      entryType: "LETTERENTRY",
      recipientId: "r1",
    } as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it("creates an activity record for a letter without storing entry content", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({}) })
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] });

    const result = await service().createEntry("alice", {
      ...validEntryFields,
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

  it("setFavorite throws Forbidden when the entry does not exist", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    await expect(service().setFavorite("alice", "alice", "e1", true))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("setFavorite updates the entry and returns the new value", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: true, data: () => ({}) });

    const result = await service().setFavorite("alice", "alice", "e1", true);

    expect(result).toEqual({ entryId: "e1", isFavorite: true });
    expect(mockTx.update).toHaveBeenCalledWith(mockQ, expect.objectContaining({ isFavorite: true }));
    expect(mockTx.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "entryFavoriteChanged" }));
  });

  it("hideEntry throws Forbidden for a non-owner", async () => {
    await expect(service().hideEntry("bob", "alice", "e1"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("hideEntry throws Forbidden when the entry does not exist", async () => {
    mockTx.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    await expect(service().hideEntry("alice", "alice", "e1"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("hideEntry updates a diary entry in a transaction and logs metadata", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ ownerUid: "alice", entryType: "DIARYENTRY", isDraft: false }) })
      .mockResolvedValueOnce({ exists: true, data: () => ({ lastSeq: 5, lastHash: "PREV" }) })
      .mockResolvedValueOnce({ empty: false, docs: [{ data: () => ({ entryHash: "PREV", sequence: 5 }) }] })
      .mockResolvedValueOnce({ exists: false });
    mockQ.get.mockResolvedValueOnce({ id: "hide_e1", data: () => ({ sequence: 6, entryHash: "HASH" }) });

    const result = await service().hideEntry("alice", "alice", "e1");

    expect(result).toEqual({ entryId: "e1", tombstoneId: "hide_e1", sequence: 6, entryHash: "HASH", isHidden: true });
    expect(mockTx.update).not.toHaveBeenCalled();
    expect(mockTx.create).toHaveBeenCalledWith(mockQ, expect.objectContaining({
      recordType: "tombstone",
      eventType: "hide",
      targetEntryId: "e1",
      sequence: 6,
      previousHash: "PREV",
    }));
    expect(mockTx.set).toHaveBeenCalledWith(mockQ, { lastSeq: 6, lastHash: "HASH" }, { merge: true });
    expect(mockTx.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "entryHidden" }));
  });

  it("hideEntry uses a transaction and writes an activity record for a letter", async () => {
    mockTx.get
      .mockResolvedValueOnce({ exists: true, data: () => ({ ownerUid: "alice", entryType: "LETTERENTRY", isDraft: false }) })
      .mockResolvedValueOnce({ exists: true, data: () => ({ lastSeq: 5, lastHash: "PREV" }) })
      .mockResolvedValueOnce({ empty: false, docs: [{ data: () => ({ entryHash: "PREV", sequence: 5 }) }] })
      .mockResolvedValueOnce({ exists: false });
    mockQ.get.mockResolvedValueOnce({ id: "hide_e1", data: () => ({ sequence: 6, entryHash: "HASH" }) });

    const result = await service().hideEntry("alice", "alice", "e1");

    expect(result).toEqual({ entryId: "e1", tombstoneId: "hide_e1", sequence: 6, entryHash: "HASH", isHidden: true });
    expect(mockTx.update).not.toHaveBeenCalled();
    const activityCall = mockTx.create.mock.calls.find(([, data]: any[]) => data?.action === "futureMessageHidden");
    expect(activityCall).toBeTruthy();
    expect(activityCall[1]).toMatchObject({ ownerUid: "alice", actorUid: "alice", entryId: "e1" });
  });
});

describe("getEntry", () => {
  it("returns null when the entry does not exist", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: false, data: () => undefined });

    const result = await service().getEntry("alice", "e1");

    expect(result).toBeNull();
  });

  it("returns the entry with its id", async () => {
    mockQ.get.mockResolvedValueOnce({
      exists: true,
      id: "e1",
      data: () => ({ title: "Day 1", journal: "hello" }),
    });

    const result = await service().getEntry("alice", "e1");

    expect(result).toEqual({ entryId: "e1", title: "Day 1", journal: "hello" });
  });
});

describe("diary query helpers", () => {
  it("lists visible entries and filters by journal when requested", async () => {
    mockQ.get.mockResolvedValueOnce({
      docs: [
        { id: "e1", data: () => ({ journal: "Personal", isHidden: false }) },
        { id: "e2", data: () => ({ journal: "Travel", isHidden: false }) },
      ],
    });

    const result = await service().listEntries("alice", "Personal");

    expect(result).toEqual([{ entryId: "e1", journal: "Personal", isHidden: false }]);
  });

  it("uses Firestore document IDs when excluding tombstoned entries", async () => {
    hiddenIds.mockResolvedValueOnce(new Set(["entry-doc-id"]));
    mockQ.get.mockResolvedValueOnce({
      docs: [
        { id: "entry-doc-id", data: () => ({ entryId: "stale-entry-id", isHidden: false }) },
      ],
    });

    const result = await service().listEntries("alice");

    expect(result).toEqual([]);
  });

  it("lists distinct non-empty journals", async () => {
    mockQ.get.mockResolvedValueOnce({
      docs: [
        { id: "e1", data: () => ({ journal: "Personal" }) },
        { id: "e2", data: () => ({ journal: "Personal" }) },
        { id: "e3", data: () => ({ journal: "" }) },
        { id: "e4", data: () => ({ journal: 42 }) },
      ],
    });

    expect(await service().listJournals("alice")).toEqual({ journals: ["Personal"] });
  });

  it("groups valid mood entries by date and applies query filters", async () => {
    const createdAt = new Date("2026-01-02T03:04:05.000Z");
    mockQ.get.mockResolvedValueOnce({
      docs: [
        { id: "e1", data: () => ({ isHidden: false, entryDate: "2026-01-02", mood: 4, journal: "Personal", entryTime: "10:30", createdAt }) },
        { id: "e2", data: () => ({ isHidden: false, entryDate: "2026-01-01", mood: 3, journal: "Personal" }) },
        { id: "e3", data: () => ({ isHidden: true, entryDate: "2026-01-02", mood: 5, journal: "Personal" }) },
        { id: "e4", data: () => ({ isHidden: false, entryDate: "invalid", mood: 2, journal: "Personal" }) },
      ],
    });

    const result = await service().listMoodCalendar("alice", {
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      journal: "Personal",
    } as any);

    expect(result).toEqual({
      days: [{
        date: "2026-01-02",
        entries: [{
          entryId: "e1",
          mood: 4,
          journal: "Personal",
          entryTime: "10:30",
          createdAt: "2026-01-02T03:04:05.000Z",
        }],
      }, {
        date: "2026-01-01",
        entries: [{
          entryId: "e2",
          mood: 3,
          journal: "Personal",
          entryTime: null,
          createdAt: null,
        }],
      }],
      totalEntries: 2,
    });
  });

  it("lists prior entries from the same month with serialized timestamps", async () => {
    mockQ.get.mockResolvedValueOnce({
      docs: [
        { id: "e1", data: () => ({ isHidden: false, entryDate: "2025-01-02", title: "Earlier", mood: 4, createdAt: { toDate: () => new Date("2025-01-02T00:00:00.000Z") } }) },
        { id: "e5", data: () => ({ isHidden: false, entryDate: "2024-01-02", title: "Oldest", createdAt: "2024-01-02T00:00:00.000Z" }) },
        { id: "e2", data: () => ({ isHidden: false, entryDate: "2026-01-02", title: "Same year" }) },
        { id: "e3", data: () => ({ isHidden: false, entryDate: "2024-02-02", title: "Different month" }) },
        { id: "e4", data: () => ({ isHidden: true, entryDate: "2023-01-02", title: "Hidden" }) },
      ],
    });

    const result = await service().listOnThisDay("alice", "2026-01-02");

    expect(result).toEqual({
      date: "2026-01-02",
      entries: [{
          entryId: "e1",
          title: "Earlier",
          entryDate: "2025-01-02",
          entryTime: null,
          journal: null,
          mood: 4,
          createdAt: "2025-01-02T00:00:00.000Z",
        }, {
          entryId: "e5",
          title: "Oldest",
          entryDate: "2024-01-02",
          entryTime: null,
          journal: null,
          mood: null,
          createdAt: "2024-01-02T00:00:00.000Z",
        }],
      totalEntries: 2,
    });
  });
});

describe("future message helpers", () => {
  it("creates future messages as unreleased letter drafts", async () => {
    const s: any = service();
    s.createEntry = jest.fn(async (_ownerUid: string, dto: any) => dto);

    const result = await s.createFutureMessage("alice", {
      title: "Letter",
      originalText: "hello",
      isDraft: false,
      entryType: "DIARYENTRY",
      isReleased: true,
    } as any);

    expect(result).toMatchObject({ isDraft: true, entryType: "LETTERENTRY", isReleased: false });
  });

  it("lists future messages with their entry ids", async () => {
    mockQ.get.mockResolvedValueOnce({
      docs: [{ id: "e1", data: () => ({ title: "Letter", entryType: "LETTERENTRY" }) }],
    });

    expect(await service().listFutureMessages("alice")).toEqual([
      { entryId: "e1", title: "Letter", entryType: "LETTERENTRY" },
    ]);
  });

  it("rejects editing a missing or non-letter future message", async () => {
    const s: any = service();
    s.getEntry = jest.fn(async () => null);
    await expect(s.editFutureMessage("alice", "e1", {})).rejects.toBeInstanceOf(NotFoundException);

    s.getEntry = jest.fn(async () => ({ entryType: "DIARYENTRY" }));
    await expect(s.editFutureMessage("alice", "e1", {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it("delegates editing a letter future message to editEntry", async () => {
    const s: any = service();
    const dto = { title: "Updated" };
    s.getEntry = jest.fn(async () => ({ entryType: "LETTERENTRY" }));
    s.editEntry = jest.fn(async (...args: any[]) => args);

    await expect(s.editFutureMessage("alice", "e1", dto)).resolves.toEqual(["alice", "alice", "e1", dto]);
  });

  it("rejects publishing a missing or non-letter future message", async () => {
    const s: any = service();
    s.getEntry = jest.fn(async () => null);
    await expect(s.publishFutureMessage("alice", "e1")).rejects.toBeInstanceOf(NotFoundException);

    s.getEntry = jest.fn(async () => ({ entryType: "DIARYENTRY" }));
    await expect(s.publishFutureMessage("alice", "e1")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("delegates publishing a letter future message to publishDraft", async () => {
    const s: any = service();
    s.getEntry = jest.fn(async () => ({ entryType: "LETTERENTRY" }));
    s.publishDraft = jest.fn(async (...args: any[]) => args);

    await expect(s.publishFutureMessage("alice", "e1")).resolves.toEqual(["alice", "alice", "e1"]);
  });
});

describe("listVersions", () => {
  it("returns version records with their document ids", async () => {
    mockQ.get.mockResolvedValueOnce({
      docs: [{ id: "v1", data: () => ({ version: 1, content: "hello" }) }],
    });

    expect(await service().listVersions("alice", "e1")).toEqual([
      { versionId: "v1", version: 1, content: "hello" },
    ]);
  });
});

describe("getEntryForViewer", () => {
  const baseEntry = {
    entryId: "e1",
    entryType: "DIARYENTRY",
    isHidden: false,
    releaseDate: "2020-01-01",
    title: "Day 1",
    people: [],
    tags: [],
    summary: "A summary",
  };

  beforeEach(() => {
    mockChainIntegrity.assertFirestoreChainValid.mockResolvedValue(undefined);
    mockLegacyService.getLegacyGrantState = jest.fn(async () => ({ active: true, released: false }));
    mockPolicyEvaluation.evaluateAccess.mockResolvedValue({ allowed: true, reason: "ok" });
  });

  it("grants the owner full access without policy evaluation", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, id: "e1", data: () => baseEntry });

    const result = await service().getEntryForViewer("alice", "alice", "e1", "full");

    expect(result).toMatchObject({ accessGranted: true });
    expect(mockPolicyEvaluation.evaluateAccess).not.toHaveBeenCalled();
  });

  it("throws AccessDenied when the entry does not exist", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: false, data: () => undefined });

    await expect(service().getEntryForViewer("alice", "alice", "e1", "full"))
      .rejects.toBeInstanceOf(AccessDenied);
  });

  it("throws AccessDenied when a non-owner requests a hidden entry", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, id: "e1", data: () => ({ ...baseEntry, isHidden: true }) });

    await expect(service().getEntryForViewer("bob", "alice", "e1", "full"))
      .rejects.toBeInstanceOf(AccessDenied);
  });

  it("throws AccessDenied when a non-owner requests an unreleased letter draft", async () => {
    mockQ.get.mockResolvedValueOnce({
      exists: true,
      id: "e1",
      data: () => ({ ...baseEntry, entryType: "LETTERENTRY", isDraft: true, recipientId: "bob" }),
    });

    await expect(service().getEntryForViewer("bob", "alice", "e1", "full"))
      .rejects.toBeInstanceOf(AccessDenied);
  });

  it("throws AccessDenied when the legacy grant is inactive", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, id: "e1", data: () => baseEntry });
    mockLegacyService.getLegacyGrantState.mockResolvedValueOnce({ active: false, released: false });

    await expect(service().getEntryForViewer("bob", "alice", "e1", "full"))
      .rejects.toBeInstanceOf(AccessDenied);
  });

  it("throws AccessDenied when the release date has not been reached", async () => {
    mockQ.get.mockResolvedValueOnce({
      exists: true,
      id: "e1",
      data: () => ({ ...baseEntry, releaseDate: "2999-01-01" }),
    });

    await expect(service().getEntryForViewer("bob", "alice", "e1", "full"))
      .rejects.toBeInstanceOf(AccessDenied);
  });

  it("throws AccessDenied when policy evaluation denies access", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, id: "e1", data: () => baseEntry });
    mockPolicyEvaluation.evaluateAccess.mockResolvedValueOnce({ allowed: false, reason: "Policy denied" });

    await expect(service().getEntryForViewer("bob", "alice", "e1", "full"))
      .rejects.toBeInstanceOf(AccessDenied);
  });

  it("returns existence-only payload for existence access", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, id: "e1", data: () => baseEntry });

    const result = await service().getEntryForViewer("bob", "alice", "e1", "existence");

    expect(result).toEqual({ accessGranted: true, exists: true });
  });

  it("returns summary payload for summary access", async () => {
    mockQ.get.mockResolvedValueOnce({ exists: true, id: "e1", data: () => baseEntry });

    const result = await service().getEntryForViewer("bob", "alice", "e1", "summary");

    expect(result).toEqual({ accessGranted: true, summary: "A summary" });
  });
});

