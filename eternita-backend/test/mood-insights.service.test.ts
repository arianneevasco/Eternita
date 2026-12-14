import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockDbState: { db: any } = { db: undefined };
jest.mock("../src/config/firebase", () => ({ getDb: () => mockDbState.db }));
jest.mock("@nestjs/common", () => ({ Injectable: () => () => undefined, Inject: () => () => undefined }));

import { DiaryService } from "../src/diary/diary.service";

describe("DiaryService mood insights", () => {
  const docs = [
    { id: "mood-2", data: () => ({ entryDate: "2026-11-23", mood: 2, isHidden: false, isDraft: false }) },
    { id: "mood-4", data: () => ({ entryDate: "2026-11-30", mood: 4, isHidden: false, isDraft: false }) },
    { id: "mood-5", data: () => ({ entryDate: "2026-11-24", mood: 5, isHidden: false, isDraft: false }) },
    { id: "no-mood", data: () => ({ entryDate: "2026-12-07", isHidden: false, isDraft: false }) },
    { id: "hidden", data: () => ({ entryDate: "2026-11-23", mood: 1, isHidden: true, isDraft: false }) },
    { id: "draft", data: () => ({ entryDate: "2026-11-23", mood: 1, isHidden: false, isDraft: true }) },
    { id: "invalid-date", data: () => ({ entryDate: "2026-02-30", mood: 5, isHidden: false, isDraft: false }) },
    { id: "invalid-mood", data: () => ({ entryDate: "2026-11-23", mood: 6, isHidden: false, isDraft: false }) },
  ];
  const query = {
    where: jest.fn<(...args: any[]) => any>(),
    get: jest.fn<() => Promise<any>>(),
  };
  const ownerDoc = { collection: jest.fn<(...args: any[]) => any>(() => query) };
  const db = { collection: jest.fn<(...args: any[]) => any>(() => ({ doc: jest.fn(() => ownerDoc) })) };

  beforeEach(() => {
    jest.clearAllMocks();
    query.where.mockReturnValue(query);
    query.get.mockResolvedValue({ docs });
    mockDbState.db = db;
  });

  it("averages valid moods by month and finds the most frequent writing weekday", async () => {
    const service = new DiaryService(undefined as any, undefined as any, { assertFirestoreChainValid: async () => undefined });

    const result = await service.getMoodInsights("owner-a");

    expect(db.collection).toHaveBeenCalledWith("users");
    expect(ownerDoc.collection).toHaveBeenCalledWith("entries");
    expect(query.where).toHaveBeenCalledWith("isHidden", "==", false);
    expect(query.where).toHaveBeenCalledWith("isDraft", "==", false);
    expect(result).toEqual({
      monthlyAverages: [{ month: "2026-11", averageMood: 3.67, entryCount: 3 }],
      bestWeekday: { weekdays: ["Monday"], entryCount: 4 },
    });
  });

  it("returns empty analytics when there are no visible published dated entries", async () => {
    query.get.mockResolvedValue({ docs: [docs[4], docs[5], docs[6]] });
    const service = new DiaryService(undefined as any, undefined as any, { assertFirestoreChainValid: async () => undefined });

    await expect(service.getMoodInsights("owner-a")).resolves.toEqual({
      monthlyAverages: [],
      bestWeekday: { weekdays: [], entryCount: 0 },
    });
  });
});
