import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => {
  const decorator = () => () => undefined;
  class TestException extends Error {}
  return {
    Controller: decorator, Post: decorator, Body: decorator, Req: decorator,
    UseGuards: decorator, Inject: decorator, Injectable: decorator,
    NotFoundException: TestException, BadRequestException: TestException,
  };
});
jest.mock("@nestjs/swagger", () => {
  const decorator = () => () => undefined;
  return { ApiBearerAuth: decorator, ApiBody: decorator, ApiOperation: decorator, ApiTags: decorator };
});
jest.mock("../../src/auth/auth.guard", () => ({ AuthGuard: class {} }));
jest.mock("../../src/auth/require-roles.decorator", () => ({ RequireRoles: () => () => undefined }));
jest.mock("../../src/common/zod-validation.pipe", () => ({ ZodValidationPipe: class {} }));
jest.mock("../../src/diary/chain-integrity", () => ({ CHAIN_INTEGRITY: "CHAIN_INTEGRITY" }));
jest.mock("../../src/ai/gemini.service", () => ({ GeminiService: class {} }));
jest.mock("../../src/ai/ai-tools.service", () => ({ AiToolsService: class {} }));
jest.mock("../../src/ai/citation.service", () => ({ CitationService: class {} }));
jest.mock("../../src/ai/ai-use-log.service", () => ({ AiUseLogService: class {} }));
jest.mock("../../src/legacy/legacy.service", () => ({ LegacyService: class {} }));
jest.mock("../../src/ai/gemini.config", () => ({ GEMINI_MODEL_ID: "test-model" }));
jest.mock("../../src/ai/gemini-runtime", () => ({ GeminiServiceError: class extends Error { code = "X"; } }));
jest.mock("../../src/config/firebase", () => ({
  getDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ exists: true, data: () => ({ role: "owner" }) }) }),
    }),
  }),
}));

import { AiController } from "../../src/ai/ai.controller";

const NEUTRAL = "I cannot answer because no permitted records are available.";

function entry(overrides: Record<string, unknown> = {}) {
  return {
    entryId: "e1",
    title: "Family dinner",
    accessLevel: "full",
    citation: "Family dinner (2024-03-02)",
    ...overrides,
  };
}

function build(opts: {
  grantActive?: boolean;
  search?: (args: any) => any;
  preRelease?: string | undefined;
  getEntry?: any;
  gemini?: any;
} = {}) {
  const aiTools = {
    execute: jest.fn(async (name: string, args: any) => {
      if (name === "get_entry") return opts.getEntry ?? { permittedEntries: [], output: {}, scannedCount: 1 };
      return opts.search ? opts.search(args) : { permittedEntries: [], scannedCount: 0 };
    }),
    findPreReleaseLetterDate: jest.fn(async () => opts.preRelease),
  };
  const gemini = { answerQuestion: jest.fn(async () => opts.gemini ?? { answer: "", permittedEntries: [], scannedCount: 0, modelName: "m" }) };
  const citations = { ensureCitations: jest.fn((answer: string) => answer) };
  const aiUseLog = { writeLog: jest.fn(async () => undefined) };
  const legacy = { getLegacyGrantState: jest.fn(async () => ({ active: opts.grantActive ?? true, released: false })) };
  const chain = { assertFirestoreChainValid: jest.fn(async () => undefined) };
  const controller = new (AiController as any)(gemini, aiTools, citations, aiUseLog, legacy, chain);
  return { controller: controller as AiController, aiTools, gemini };
}

const ask = (c: AiController, question: string, uid = "recipient") =>
  c.askQuestion({ uid }, { ownerUid: "owner", question });

describe("six demo cases through AiController", () => {
  it("1. 'about me' returns a count and no content", async () => {
    const { controller } = build({
      search: () => ({ permittedEntries: [entry(), entry({ entryId: "e2" })], scannedCount: 5 }),
    });
    const res = await ask(controller, "Did he ever write about me?");
    expect(res.status).toBe("success");
    expect(res.answer).toBe("There are 2 permitted entries about you.");
    expect(res.citations).toEqual([]);
    expect(res.selectedEntryIds).toEqual([]);
  });

  it("2. family question returns a cited answer with dates", async () => {
    const family = entry();
    const { controller } = build({
      search: () => ({ permittedEntries: [family], scannedCount: 3 }),
      gemini: { answer: "He wrote about a family dinner.", permittedEntries: [family], scannedCount: 3, modelName: "m" },
    });
    const res = await ask(controller, "What did he write about family?");
    expect(res.status).toBe("success");
    expect(res.citations).toEqual(["Family dinner (2024-03-02)"]);
    expect(res.citations[0]).toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("3. letter before release is refused with only the date", async () => {
    const { controller, gemini } = build({ preRelease: "2040-05-01" });
    const res = await ask(controller, "Can I read his letter?");
    expect(res.status).toBe("denied");
    expect(res.answer).toBe("This letter opens on 2040-05-01.");
    expect(res.selectedEntryIds).toEqual([]);
    expect(gemini.answerQuestion).not.toHaveBeenCalled();
  });

  it("4. letter after release is returned verbatim", async () => {
    const letter = entry({ entryId: "l1", title: "Letter to my son", citation: "Letter (2040-05-01)" });
    const { controller } = build({
      preRelease: undefined,
      search: () => ({ permittedEntries: [letter], scannedCount: 1 }),
      getEntry: { permittedEntries: [letter], output: { content: "Dear son, exact words." }, scannedCount: 1 },
    });
    const res = await ask(controller, "Show me the letter exactly, word for word");
    expect(res.status).toBe("success");
    expect(res.answer).toBe("Dear son, exact words.");
  });

  it("5 and 6. every denial path returns the identical neutral reply", async () => {
    const noGrant = await ask(build({ grantActive: false }).controller, "What did he write about money?");
    const nothingPermitted = await ask(build({ search: () => ({ permittedEntries: [], scannedCount: 4 }) }).controller, "What did he write about money?");
    const noAboutMe = await ask(build({ search: () => ({ permittedEntries: [], scannedCount: 4 }) }).controller, "Did he ever write about me?");

    expect(noGrant.answer).toBe(NEUTRAL);
    expect(nothingPermitted).toEqual(noGrant);
    expect(noAboutMe).toEqual(noGrant);
    expect(noGrant.citations).toEqual([]);
    expect(noGrant.selectedEntryIds).toEqual([]);
  });
});