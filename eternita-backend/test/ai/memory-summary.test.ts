import { describe, expect, it } from "@jest/globals";
import { getManilaMonthPeriod, getManilaWeekPeriod } from "../../src/ai/memory-summary-period";
import { selectMonthlyEntries } from "../../src/ai/memory-summary-selection";

describe("memory summary Manila periods", () => {
  it("uses Monday through Sunday for a week crossing a month boundary", () => {
    expect(getManilaWeekPeriod("2024-03-01")).toEqual({ startDate: "2024-02-26", endDate: "2024-03-03" });
  });

  it("keeps the supplied Manila calendar date stable around UTC midnight", () => {
    // Date-only entry/request values denote the Manila calendar date; no host timezone conversion is applied.
    expect(getManilaWeekPeriod("2024-01-01")).toEqual({ startDate: "2024-01-01", endDate: "2024-01-07" });
    expect(getManilaWeekPeriod("2024-03-03")).toEqual({ startDate: "2024-02-26", endDate: "2024-03-03" });
    expect(getManilaWeekPeriod("2024-03-04")).toEqual({ startDate: "2024-03-04", endDate: "2024-03-10" });
  });

  it("calculates month ends including leap day and year rollover", () => {
    expect(getManilaMonthPeriod("2024-02")).toEqual({ startDate: "2024-02-01", endDate: "2024-02-29" });
    expect(getManilaMonthPeriod("2026-12")).toEqual({ startDate: "2026-12-01", endDate: "2026-12-31" });
  });

  it("prioritizes favorites and then spreads monthly selections across dates", () => {
    const permitted = [
      { entryId: "fav", entryDate: "2024-03-01", accessLevel: "full" as const, citation: "fav citation", content: "fav" },
      ...["a1", "a2", "b1", "c1"].map((entryId) => ({
        entryId, entryDate: entryId.startsWith("a") ? "2024-03-02" : entryId.startsWith("b") ? "2024-03-03" : "2024-03-04",
        accessLevel: "full" as const, citation: entryId, content: entryId,
      })),
    ];
    const candidates = [
      { entryId: "fav", isFavorite: true },
      ...["a1", "a2", "b1", "c1"].map((entryId) => ({ entryId, isFavorite: false })),
    ];
    expect(selectMonthlyEntries(permitted, candidates).map((entry) => entry.entryId)).toEqual(["fav", "a1", "b1", "c1", "a2"]);
  });
});
