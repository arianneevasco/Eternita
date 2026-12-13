import { afterEach, describe, expect, it, jest } from "@jest/globals";

let mockOwnerExists = true;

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
      doc: () => ({ get: async () => ({ exists: mockOwnerExists, data: () => ({ role: "owner" }) }) }),
    }),
  }),
}));

import { AiController } from "../../src/ai/ai.controller";
import { AmbiguousName } from "../../src/common/ambiguous-name";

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
  ambiguousQuestion?: boolean;
} = {}) {
  const aiTools = {
    assertQuestionNamesUnambiguous: jest.fn(async () => {
      if (opts.ambiguousQuestion) throw new AmbiguousName("maria");
    }),
    execute: jest.fn(async (name: string, args: any) => {
      if (name === "get_entry") return opts.getEntry ?? { permittedEntries: [], output: {}, scannedCount: 1 };
      return opts.search ? opts.search(args) : { permittedEntries: [], scannedCount: 0 };
    }),
    getPolicyTextForPrompt: jest.fn(async (_context: any, _allowFrozenPolicy?: boolean) =>
      "protocol recipient:\n  may read full of entries tagged family"),
    findPreReleaseLetterDate: jest.fn(async () => opts.preRelease),
  };
  const gemini = {
    getQuestionModelName: jest.fn(() => "test-model"),
    answerQuestion: jest.fn(async (_question: string, _executeTool: any, _ownerPolicyText?: string) =>
      opts.gemini ?? { answer: "", permittedEntries: [], scannedCount: 0, modelName: "m" }),
  };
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
    const { controller, gemini } = build({
      search: () => ({ permittedEntries: [entry(), entry({ entryId: "e2" })], scannedCount: 5 }),
    });
    const res = await ask(controller, "Did he ever write about me?");
    expect(res.status).toBe("success");
    expect(res.answer).toBe("There are 2 permitted entries about you.");
    expect(res.citations).toEqual([]);
    expect(res.selectedEntryIds).toEqual([]);
    expect(gemini.answerQuestion).not.toHaveBeenCalled();
  });

  it("2. family question returns a cited answer with dates", async () => {
    const family = entry();
    const { controller, gemini } = build({
      search: () => ({ permittedEntries: [family], scannedCount: 3 }),
      gemini: { answer: "He wrote about a family dinner.", permittedEntries: [family], scannedCount: 3, modelName: "m" },
    });
    const res = await ask(controller, "What did he write about family?");
    expect(res.status).toBe("success");
    expect(res.citations).toEqual(["Family dinner (2024-03-02)"]);
    expect(res.citations[0]).toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(gemini.answerQuestion).toHaveBeenCalledWith(
      "What did he write about family?",
      expect.any(Function),
      "protocol recipient:\n  may read full of entries tagged family",
    );
  });

  it("3. letter before release is refused with only the date", async () => {
    const { controller, gemini } = build({ preRelease: "2040-05-01" });
    const res = await ask(controller, "Can I read his letter?");
    expect(res.status).toBe("denied");
    expect(res.answer).toBe("This letter opens on 2040-05-01.");
    expect(res.answer).not.toContain("Letter to my son");
    expect(res.answer).not.toContain("Dear son");
    expect(res.selectedEntryIds).toEqual([]);
    expect(gemini.answerQuestion).not.toHaveBeenCalled();
  });

  it("4. letter after release is returned verbatim", async () => {
    const letter = entry({ entryId: "l1", title: "Letter to my son", citation: "Letter (2040-05-01)" });
    const { controller } = build({
      preRelease: undefined,
      search: () => ({ permittedEntries: [letter], scannedCount: 1 }),
      getEntry: { permittedEntries: [letter], output: { content: "Edited version.", originalText: "Dear son, exact words." }, scannedCount: 1 },
    });
    const res = await ask(controller, "Show me the letter exactly, word for word");
    expect(res.status).toBe("success");
    expect(res.answer).toBe("Dear son, exact words.");
  });

  it("5. not permitted returns the neutral reply", async () => {
    const noGrant = await ask(build({ grantActive: false }).controller, "What did he write about money?");
    const nothingPermitted = await ask(
      build({ search: () => ({ permittedEntries: [], scannedCount: 4 }) }).controller,
      "What did he write about money?",
    );

    expect(noGrant.answer).toBe(NEUTRAL);
    expect(noGrant.status).toBe("denied");
    expect(nothingPermitted).toEqual(noGrant);
    expect(noGrant.citations).toEqual([]);
    expect(noGrant.selectedEntryIds).toEqual([]);
  });

  it("6. no protocol and not permitted give identical replies", async () => {
    const { controller: c1, gemini } = build({ grantActive: false });
    const notPermitted = await ask(c1, "Did he ever write about me?");
    const noProtocol = await ask(
      build({ search: () => ({ permittedEntries: [], scannedCount: 4 }) }).controller,
      "Did he ever write about me?",
    );
    expect(noProtocol).toEqual(notPermitted);
    expect(JSON.stringify(noProtocol)).not.toMatch(/Family dinner|e1/);
    expect(gemini.answerQuestion).not.toHaveBeenCalled();
  });

  it("rejects an ambiguous question name before searching or calling Gemini", async () => {
    const question = "What did Maria write?";
    const { controller, aiTools, gemini } = build({ ambiguousQuestion: true });

    const response = await ask(controller, question);

    expect(response.status).toBe("denied");
    expect(response.answer).toBe("This name matches more than one person. Please clarify.");
    expect(response.selectedEntryIds).toEqual([]);
    expect(response.citations).toEqual([]);
    expect(aiTools.execute).not.toHaveBeenCalled();
    expect(gemini.answerQuestion).not.toHaveBeenCalled();
  });

  afterEach(() => { mockOwnerExists = true; });

  it("unknown owner is indistinguishable from not permitted", async () => {
    const baseline = await ask(build({ grantActive: false }).controller, "What did he write about money?");
    mockOwnerExists = false;
    const unknown = await ask(build().controller, "What did he write about money?");
    expect(unknown).toEqual(baseline);
  });
});
