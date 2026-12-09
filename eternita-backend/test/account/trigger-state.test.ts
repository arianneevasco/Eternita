import { describe, expect, it } from "@jest/globals";
import { getDeathReportState } from "../../src/account/trigger-state";

function fakeDb(reports: any[]) {
  return {
    collection: () => ({ doc: () => ({ collection: () => ({ where: () => ({
      get: async () => ({ docs: reports.map((data) => ({ data: () => data })) }),
    }) }) }) }),
  } as any;
}

const at = (iso: string) => ({ toDate: () => new Date(iso) });

describe("getDeathReportState", () => {
  it("returns none with no reports", async () => {
    await expect(getDeathReportState(fakeDb([]), "o", false))
      .resolves.toEqual({ deathReportState: "none", confirmAfter: null });
  });

  it("returns pending with the earliest deadline", async () => {
    const db = fakeDb([{ confirmAfter: at("2026-12-12T00:00:00Z") }, { confirmAfter: at("2026-12-10T00:00:00Z") }]);
    await expect(getDeathReportState(db, "o", false))
      .resolves.toEqual({ deathReportState: "pending", confirmAfter: "2026-12-10T00:00:00.000Z" });
  });

  it("returns confirmed once deceased", async () => {
    await expect(getDeathReportState(fakeDb([]), "o", true))
      .resolves.toEqual({ deathReportState: "confirmed", confirmAfter: null });
  });

  it("never exposes the reporter's uid", async () => {
    const db = fakeDb([{ confirmAfter: at("2026-12-10T00:00:00Z"), submittedByUid: "reporter-secret" }]);
    const result = await getDeathReportState(db, "o", false);
    expect(JSON.stringify(result)).not.toContain("reporter-secret");
  });
});