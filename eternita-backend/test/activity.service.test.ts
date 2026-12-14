import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../src/config/firebase", () => ({ getDb: jest.fn() }));
jest.mock("@nestjs/common", () => ({
  Injectable: () => () => undefined,
  BadRequestException: class BadRequestException extends Error { status = 400; },
}));

import { getDb } from "../src/config/firebase";
import { ActivityService } from "../src/activity/activity.service";

describe("ActivityService", () => {
  const documents = [
    { id: "old", data: () => ({ action: "registerOwner", at: new Date("2026-01-01T00:00:00.000Z") }) },
    { id: "new", data: () => ({ activityId: "new", ownerUid: "owner-a", actorUid: "recipient-a", action: "deathReportSubmitted", createdAt: new Date("2026-02-01T00:00:00.000Z"), reportId: "report-1" }) },
    { id: "newest", data: () => ({ action: "deathReportConfirmed", createdAt: new Date("2026-03-01T00:00:00.000Z") }) },
  ];
  const collection = { get: jest.fn<() => Promise<any>>() };
  const db = { collection: jest.fn<(name: string) => any>(() => ({ doc: jest.fn(() => ({ collection: jest.fn(() => collection) })) })) };

  beforeEach(() => {
    jest.clearAllMocks();
    collection.get.mockResolvedValue({ docs: documents });
    (getDb as jest.Mock).mockReturnValue(db);
  });

  it("normalizes legacy timestamps and returns newest-first cursor pages", async () => {
    const service = new ActivityService();
    const first = await service.list("owner-a", { limit: 2, cursor: undefined, action: undefined });
    expect(first).toEqual({
      items: [
        { activityId: "newest", action: "deathReportConfirmed", createdAt: "2026-03-01T00:00:00.000Z", details: {} },
        { activityId: "new", action: "deathReportSubmitted", actorUid: "recipient-a", createdAt: "2026-02-01T00:00:00.000Z", details: { reportId: "report-1" } },
      ],
      nextCursor: "new",
    });
    const second = await service.list("owner-a", { limit: 2, cursor: first.nextCursor ?? undefined, action: undefined });
    expect(second.items).toEqual([{ activityId: "old", action: "registerOwner", createdAt: "2026-01-01T00:00:00.000Z", details: {} }]);
    expect(second.nextCursor).toBeNull();
    expect(db.collection).toHaveBeenCalledWith("users");
  });

  it("filters by exact action and rejects an unknown cursor", async () => {
    const service = new ActivityService();
    const filtered = await service.list("owner-a", { limit: 20, cursor: undefined, action: "registerOwner" });
    expect(filtered.items.map((item) => item.activityId)).toEqual(["old"]);
    await expect(service.list("owner-a", { limit: 20, cursor: "unknown", action: undefined })).rejects.toMatchObject({ status: 400 });
  });

  it("normalizes flattened and nested records while exposing allowlisted details only", async () => {
    collection.get.mockResolvedValue({ docs: [
      { id: "flat", data: () => ({ action: "deathReportSubmitted", reportId: "report-2", password: "must-not-appear", entryText: "SECRET_CONTENT", at: new Date("2026-04-01T00:00:00Z") }) },
      { id: "nested", data: () => ({ action: "policyCreated", details: { policyId: "policy-1", status: "active", policyText: "secret policy", accessToken: "secret" }, createdAt: new Date("2026-04-02T00:00:00Z") }) },
    ] });
    const result = await new ActivityService().list("owner-a", { limit: 20, cursor: undefined, action: undefined });
    expect(result.items.map((item) => item.details)).toEqual([
      { policyId: "policy-1", status: "active" },
      { reportId: "report-2" },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/must-not-appear|SECRET_CONTENT|secret policy|accessToken|password/);
  });
});
