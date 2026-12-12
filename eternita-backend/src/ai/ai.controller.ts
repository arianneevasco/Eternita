import { Body, Controller, Inject, Post, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { AuthGuard } from "../auth/auth.guard";
import { getDb } from "../config/firebase";
import { GeminiService } from "./gemini.service";
import { AiToolsService, type AiToolContext } from "./ai-tools.service";
import { CitationService } from "./citation.service";
import { AiUseLogService } from "./ai-use-log.service";
import { getAuthenticatedViewerUid, isAboutAskerQuestion, type PermittedEntry } from "./access-context";
import { hashPrompt, normalizePromptCategory } from "./ai-log";
import { GEMINI_MODEL_ID } from "./gemini.config";
import { GeminiServiceError } from "./gemini-runtime";
import { LegacyService } from "../legacy/legacy.service";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequireRoles } from "../auth/require-roles.decorator";
import { CHAIN_INTEGRITY, type ChainIntegrityVerifier } from "../diary/chain-integrity";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { AmbiguousName } from "../common/ambiguous-name";

const aiAskSchema = z.object({
  ownerUid: z.string().trim().min(1, CLIENT_MESSAGES.AI_OWNER_UID_REQUIRED),
  question: z.string().trim().min(1, CLIENT_MESSAGES.AI_QUESTION_REQUIRED).max(4_000, CLIENT_MESSAGES.AI_QUESTION_TOO_LONG),
  promptCategory: z.string().trim().max(100, CLIENT_MESSAGES.AI_PROMPT_CATEGORY_TOO_LONG).optional(),
}).strict();

type AiAskBody = z.infer<typeof aiAskSchema>;

const NEUTRAL_DENIAL = CLIENT_MESSAGES.NEUTRAL_AI_DENIAL;

@Controller("ai")
@UseGuards(AuthGuard)
@ApiTags("AI")
@ApiBearerAuth()
export class AiController {
  constructor(
    private readonly geminiService: GeminiService,
    private readonly aiTools: AiToolsService,
    private readonly citations: CitationService,
    private readonly aiUseLog: AiUseLogService,
    private readonly legacyService: LegacyService,
    @Inject(CHAIN_INTEGRITY) private readonly chainIntegrity: ChainIntegrityVerifier,
  ) {}

  @Post("ask")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "Ask a question grounded in policy-permitted entries" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["ownerUid", "question"], properties: { ownerUid: { type: "string", minLength: 1 }, question: { type: "string", minLength: 1, maxLength: 4000 }, promptCategory: { type: "string", maxLength: 100 } } } })
  async askQuestion(
    @Req() request: { uid: string; res?: { status(code: number): unknown } },
    @Body(new ZodValidationPipe(aiAskSchema)) body: AiAskBody,
  ) {
    const startedAt = Date.now();
    const requesterUid = getAuthenticatedViewerUid(request);
    const modelName = this.geminiService.getQuestionModelName();
    let selectedEntries: PermittedEntry[] = [];
    let legacyGrant = { active: true, released: false };
    let scanSize = 0;

    try {
      const ownerSnapshot = await getDb().collection("users").doc(body.ownerUid).get();
      if (!ownerSnapshot.exists || ownerSnapshot.data()?.role !== "owner") {
        return this.denied(requesterUid, body, selectedEntries, modelName, startedAt, scanSize);
      }
      const ownerDeceased = ownerSnapshot.data()?.deceased === true;
      await this.chainIntegrity.assertFirestoreChainValid(body.ownerUid);
      const toolContext: AiToolContext = { requesterUid, ownerUid: body.ownerUid };
      if (requesterUid !== body.ownerUid) {
        legacyGrant = await this.legacyService.getLegacyGrantState(requesterUid, body.ownerUid);
        if (!legacyGrant.active) {
          return this.denied(requesterUid, body, selectedEntries, modelName, startedAt, scanSize);
        }
      }

      await this.aiTools.assertQuestionNamesUnambiguous(toolContext, body.question);

      if (isAboutAskerQuestion(body.question)) {
        const search = await this.aiTools.execute("search_entries", { aboutAsker: true, limit: 50 }, toolContext);
        scanSize = search.scannedCount;
        const matches = search.permittedEntries;
        const permittedEntryCount = search.permittedEntryCount ?? matches.length;
        if (permittedEntryCount === 0) {
          return this.denied(requesterUid, body, [], modelName, startedAt, scanSize);
        }
        const answer = `There ${permittedEntryCount === 1 ? "is" : "are"} ${permittedEntryCount} permitted ${permittedEntryCount === 1 ? "entry" : "entries"} about you.`;
        await this.writeLog(requesterUid, body, matches, modelName, "success", startedAt, undefined, undefined, scanSize, permittedEntryCount);
        return { answer, status: "success", error: null, citations: [], selectedEntryIds: [], accessLevels: {} };
      }

      const preReleaseDate = requesterUid !== body.ownerUid && legacyGrant.active
        ? await this.aiTools.findPreReleaseLetterDate(toolContext, body.question)
        : undefined;
      if (preReleaseDate) {
        const answer = `This letter opens on ${preReleaseDate}.`;
        await this.writeLog(requesterUid, body, [], modelName, "denied", startedAt, undefined, undefined, scanSize);
        return { answer, status: "denied", error: { code: "NO_PERMITTED_ENTRIES", message: answer }, citations: [], selectedEntryIds: [], accessLevels: {} };
      }

      // Preserve the established byte-for-byte response for explicit verbatim
      // letter requests, while routing discovery and retrieval through the tools.
      if (/\b(letter|message)\b/i.test(body.question) && /\b(verbatim|exactly|word for word)\b/i.test(body.question)) {
        const search = await this.aiTools.execute("search_entries", { query: body.question, limit: 50 }, toolContext);
        scanSize = search.scannedCount;
        const letter = search.permittedEntries.find((entry) =>
          entry.accessLevel === "full" && /\b(letter|message)\b/i.test(`${entry.title ?? ""} ${entry.citation}`),
        );
        if (letter) {
          const fetched = await this.aiTools.execute("get_entry", { entryId: letter.entryId }, toolContext);
          const text = fetched.output.originalText;
          if (typeof text === "string") {
            selectedEntries = fetched.permittedEntries;
            await this.writeLog(requesterUid, body, selectedEntries, modelName, "success", startedAt, undefined, undefined, scanSize);
            return {
              answer: text,
              status: "success",
              error: null,
              citations: selectedEntries.map((entry) => entry.citation),
              selectedEntryIds: selectedEntries.map((entry) => entry.entryId),
              accessLevels: Object.fromEntries(selectedEntries.map((entry) => [entry.entryId, entry.accessLevel])),
            };
          }
        }
      }

      const available = await this.aiTools.execute("search_entries", { limit: 1 }, toolContext);
      scanSize = Math.max(scanSize, available.scannedCount);
      if (available.permittedEntries.length === 0) {
        return this.denied(requesterUid, body, [], modelName, startedAt, scanSize);
      }

      const ownerPolicyText = await this.aiTools.getPolicyTextForPrompt(
        toolContext,
        ownerDeceased || legacyGrant.released,
      );
      const result = await this.geminiService.answerQuestion(
        body.question,
        (name, args) => this.aiTools.execute(name, args, toolContext),
        ownerPolicyText,
      );
      selectedEntries = result.permittedEntries.slice(0, 20);
      scanSize = result.scannedCount;
      if (selectedEntries.length === 0) {
        return this.denied(requesterUid, body, selectedEntries, modelName, startedAt, scanSize);
      }
      const answer = this.citations.ensureCitations(result.answer, selectedEntries);
      await this.writeLog(requesterUid, body, selectedEntries, result.modelName, "success", startedAt, undefined, result.tokenUsage, scanSize);

      return {
        answer,
        status: "success",
        error: null,
        citations: selectedEntries.map((entry) => entry.citation),
        selectedEntryIds: selectedEntries.map((entry) => entry.entryId),
        accessLevels: Object.fromEntries(selectedEntries.map((entry) => [entry.entryId, entry.accessLevel])),
      };
    } catch (error) {
      await this.writeLog(requesterUid, body, selectedEntries, modelName, "error", startedAt, error, undefined, scanSize);
      if (error instanceof AmbiguousName) {
        return {
          answer: CLIENT_MESSAGES.AMBIGUOUS_NAME_OWNER,
          status: "denied",
          error: {
            code: "AMBIGUOUS_NAME",
            message: CLIENT_MESSAGES.AMBIGUOUS_NAME_OWNER,
          },
          citations: [],
          selectedEntryIds: [],
          accessLevels: {},
        };
      }
      const code = error instanceof GeminiServiceError
        ? error.code
        : "AI_BACKEND_ERROR";
      return {
        answer: "I cannot answer this request right now.",
        status: "error",
        error: {
          code,
          message: CLIENT_MESSAGES.AI_REQUEST_FAILED,
        },
        citations: [],
        selectedEntryIds: [],
        accessLevels: {},
      };
    }
  }

  private async denied(
    requesterUid: string,
    body: AiAskBody,
    entries: PermittedEntry[],
    modelName: string,
    startedAt: number,
    scanSize: number,
  ) {
    await this.writeLog(requesterUid, body, entries, modelName, "denied", startedAt, undefined, undefined, scanSize);
    return {
      answer: NEUTRAL_DENIAL,
      status: "denied",
      error: { code: "NO_PERMITTED_ENTRIES", message: NEUTRAL_DENIAL },
      citations: [],
      selectedEntryIds: [],
      accessLevels: {},
    };
  }

  private async writeLog(
    authenticatedUserUid: string,
    body: AiAskBody,
    entries: PermittedEntry[],
    modelName: string,
    responseStatus: "success" | "denied" | "error",
    startedAt: number,
    error?: unknown,
    tokenUsage?: unknown,
    scanSize = 0,
    permittedEntryCount?: number,
  ): Promise<void> {
    try {
      await this.aiUseLog.writeLog({
        authenticatedUserUid,
        requestTimestamp: new Date(),
        promptCategory: normalizePromptCategory(body.promptCategory?.slice(0, 100)),
        promptLength: typeof body.question === "string" ? body.question.length : 0,
        promptHash: hashPrompt(typeof body.question === "string" ? body.question : ""),
        tokenUsage,
        selectedEntryIds: entries.map((entry) => entry.entryId),
        accessLevels: Object.fromEntries(entries.map((entry) => [entry.entryId, entry.accessLevel])),
        modelName,
        responseStatus,
        latencyMs: Date.now() - startedAt,
        scanSize,
        permittedEntryCount,
        error: error instanceof Error ? error.name : error ? "Unknown AI error" : undefined,
      });
    } catch {
      // Logging failure must not expose diary data or replace the safe AI response.
    }
  }
}
