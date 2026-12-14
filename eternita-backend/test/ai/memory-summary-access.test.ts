import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => ({
  Injectable: () => (target: any) => target,
  Inject: () => () => undefined,
}));

jest.mock("../../src/config/firebase", () => ({
  getDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ exists: true, data: () => ({ role: "owner" }) }) }),
    }),
  }),
}));

jest.mock("../../src/diary/chain-integrity", () => ({ CHAIN_INTEGRITY: "CHAIN_INTEGRITY" }));
jest.mock("../../src/legacy/legacy.service", () => ({ LegacyService: class {} }));
jest.mock("../../src/ai/context-filter.service", () => ({ ContextFilterService: class {} }));
jest.mock("../../src/ai/gemini.service", () => ({ GeminiService: class {} }));
jest.mock("../../src/ai/citation.service", () => ({ CitationService: class {} }));
jest.mock("../../src/ai/ai-use-log.service", () => ({ AiUseLogService: class {} }));

import { MemorySummaryService } from "../../src/ai/memory-summary.service";

const contextFilter: any = { filterEntries: jest.fn() };
const gemini: any = { summarizeEntries: jest.fn() };
const citations: any = { ensureCitations: jest.fn((text: string) => text) };
const logs: any = { writeLog: jest.fn() };
const legacy: any = { getLegacyGrantState: jest.fn() };
const chain: any = { assertFirestoreChainValid: jest.fn() };

function makeService(candidates: any[]) {
  const service = new MemorySummaryService(contextFilter, gemini, citations, logs, legacy, chain);
  (service as any).getCandidates = jest.fn(async () => ({
    candidates, size: candidates.length, exceeded: false,
  }));
  return service;
}

const secret = { entryId: "secret", entryDate: "2026-01-02", content: "SECRET TEXT" };
const ok = { entryId: "ok", entryDate: "2026-01-03", content: "visible" };

beforeEach(() => {
  jest.clearAllMocks();
  legacy.getLegacyGrantState.mockResolvedValue({ active: true, released: true } as never);
  gemini.summarizeEntries.mockResolvedValue({ answer: "summary", modelName: "m" } as never);
});

describe("memory summary access", () => {
  it("never sends filtered-out entries to Gemini", async () => {
    contextFilter.filterEntries.mockResolvedValue(
      [{ ...ok, accessLevel: "full", citation: "c" }] as never);
    await makeService([secret, ok]).summarizeLifeStory("asker", "owner");
    const sent = JSON.stringify(gemini.summarizeEntries.mock.calls);
    expect(sent).not.toContain("SECRET TEXT");
    expect(sent).toContain("visible");
  });

  it("does not call Gemini for summary-level or existence-level entries", async () => {
    contextFilter.filterEntries.mockResolvedValue(
      [{ ...secret, accessLevel: "summary", citation: "c" }] as never);
    const result = await makeService([secret]).summarizeLifeStory("asker", "owner");
    expect(gemini.summarizeEntries).not.toHaveBeenCalled();
    expect(result.status).toBe("nothing_to_summarize");
  });

  it("returns the same nothing response with no active grant", async () => {
    legacy.getLegacyGrantState.mockResolvedValue({ active: false, released: false } as never);
    const result = await makeService([secret]).summarizeLifeStory("asker", "owner");
    expect(result.summary).toBe("Nothing to summarize.");
    expect(contextFilter.filterEntries).not.toHaveBeenCalled();
    expect(gemini.summarizeEntries).not.toHaveBeenCalled();
  });

  it("passes the released flag to the filter", async () => {
    contextFilter.filterEntries.mockResolvedValue([] as never);
    await makeService([secret]).summarizeLifeStory("asker", "owner");
    expect(contextFilter.filterEntries).toHaveBeenCalledWith("asker", "owner", [secret], true);
  });
});
