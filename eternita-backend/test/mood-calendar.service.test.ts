import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../src/config/firebase", () => ({ getDb: jest.fn() }));
jest.mock("@nestjs/common", () => ({ Injectable: () => () => undefined, Inject: () => () => undefined }));

import { getDb } from "../src/config/firebase";
import { DiaryService } from "../src/diary/diary.service";

describe("DiaryService mood calendar", () => {
  const docs = [
    { id: "entry-old", data: () => ({ entryDate: "2026-11-28", entryTime: "09:00", mood: 2, journal: "Personal", isHidden: false, createdAt: new Date("2026-11-28T09:00:00.000Z") }) },
    { id: "entry-new", data: () => ({ entryDate: "2026-11-29", entryTime: "20:30", mood: 5, journal: "Family", isHidden: false, createdAt: new Date("2026-11-29T20:30:00.000Z") }) },
    { id: "entry-hidden", data: () => ({ entryDate: "2026-11-29", mood: 1, journal: "Personal", isHidden: true }) },
  ];
  const query = { where: jest.fn<(...args: any[]) => any>(), orderBy: jest.fn<(...args: any[]) => any>(), get: jest.fn<() => Promise<any>>() };
  const entries = { where: jest.fn<(...args: any[]) => any>(() => query) };
  const ownerDoc = { collection: jest.fn<(...args: any[]) => any>(() => entries) };
  const db = { collection: jest.fn<(...args: any[]) => any>(() => ({ doc: jest.fn(() => ownerDoc) })) };

  beforeEach(() => {
    jest.clearAllMocks();
    entries.where.mockReturnValue(query);
    query.orderBy.mockReturnValue(query);
    query.get.mockResolvedValue({ docs });
    (getDb as jest.Mock).mockReturnValue(db);
  });

  it("groups visible moods by entry date in newest-first order under the owner's entries", async () => {
    const service = new DiaryService(undefined as any, undefined as any, { assertFirestoreChainValid: async () => undefined });
    const result = await service.listMoodCalendar("owner-a", {});
    expect(db.collection).toHaveBeenCalledWith("users");
    expect(ownerDoc.collection).toHaveBeenCalledWith("entries");
    expect(entries.where).toHaveBeenCalledWith("isHidden", "==", false);
    expect(result.days).toEqual([
      { date: "2026-11-29", entries: [{ entryId: "entry-new", mood: 5, journal: "Family", entryTime: "20:30", createdAt: "2026-11-29T20:30:00.000Z" }] },
      { date: "2026-11-28", entries: [{ entryId: "entry-old", mood: 2, journal: "Personal", entryTime: "09:00", createdAt: "2026-11-28T09:00:00.000Z" }] },
    ]);
    expect(result.totalEntries).toBe(2);
  });

  it("applies inclusive date and exact journal filters", async () => {
    const service = new DiaryService(undefined as any, undefined as any, { assertFirestoreChainValid: async () => undefined });
    const result = await service.listMoodCalendar("owner-a", {
      startDate: "2026-11-29",
      endDate: "2026-11-29",
      journal: "Family",
    });
    expect(result.days).toEqual([
      { date: "2026-11-29", entries: [{ entryId: "entry-new", mood: 5, journal: "Family", entryTime: "20:30", createdAt: "2026-11-29T20:30:00.000Z" }] },
    ]);
    expect(result.totalEntries).toBe(1);
  });

  it("returns only visible same-month/day entries from previous years, newest year first", async () => {
    query.get.mockResolvedValue({ docs: [
      { id: "old", data: () => ({ entryDate: "2023-11-29", title: "Older", isHidden: false, createdAt: new Date("2023-11-29T10:00:00Z") }) },
      { id: "recent", data: () => ({ entryDate: "2025-11-29", title: "Recent", isHidden: false, createdAt: new Date("2025-11-29T10:00:00Z") }) },
      { id: "today", data: () => ({ entryDate: "2026-11-29", title: "Today", isHidden: false }) },
      { id: "future", data: () => ({ entryDate: "2027-11-29", title: "Future", isHidden: false }) },
      { id: "other-day", data: () => ({ entryDate: "2025-11-28", title: "Other day", isHidden: false }) },
      { id: "hidden", data: () => ({ entryDate: "2024-11-29", title: "Hidden", isHidden: true }) },
    ] });

    const service = new DiaryService(undefined as any, undefined as any, { assertFirestoreChainValid: async () => undefined });
    const result = await service.listOnThisDay("owner-a", "2026-11-29");
    expect(result).toEqual({
      date: "2026-11-29",
      entries: [
        { entryId: "recent", title: "Recent", entryDate: "2025-11-29", entryTime: null, journal: null, mood: null, createdAt: "2025-11-29T10:00:00.000Z" },
        { entryId: "old", title: "Older", entryDate: "2023-11-29", entryTime: null, journal: null, mood: null, createdAt: "2023-11-29T10:00:00.000Z" },
      ],
      totalEntries: 2,
    });
    expect(ownerDoc.collection).toHaveBeenCalledWith("entries");
    expect(entries.where).toHaveBeenCalledWith("isHidden", "==", false);
  });
});
