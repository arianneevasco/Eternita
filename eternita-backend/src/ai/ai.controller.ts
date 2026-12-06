import { Body, Controller, Inject, NotFoundException, Post, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { AuthGuard } from "../auth/auth.guard";
import { getDb } from "../config/firebase";
import { ContextFilterService } from "./context-filter.service";
import { GeminiService } from "./gemini.service";
import { CitationService } from "./citation.service";
import { AiUseLogService } from "./ai-use-log.service";
import type { CandidateEntry } from "./access-context";
import { AI_ENTRY_SCAN_LIMIT, getAuthenticatedViewerUid, isAboutAskerQuestion, matchesAskerIdentity } from "./access-context";
import { hashPrompt, normalizePromptCategory } from "./ai-log";
import { GEMINI_MODEL_ID } from "./gemini.config";
import { GeminiServiceError } from "./gemini-runtime";
import { LegacyService } from "../legacy/legacy.service";
import { PolicyEvaluationService } from "../policy/policy-evaluation.service";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequireRoles } from "../auth/require-roles.decorator";
import { CHAIN_INTEGRITY, type ChainIntegrityVerifier } from "../diary/chain-integrity";

const aiAskSchema = z.object({
  ownerUid: z.string().trim().min(1, "ownerUid is required"),
  question: z.string().trim().min(1, "question is required").max(4_000, "question is too long"),
  promptCategory: z.string().trim().max(100, "promptCategory is too long").optional(),
}).strict();

type AiAskBody = z.infer<typeof aiAskSchema>;

const NEUTRAL_DENIAL = "I cannot answer because no permitted records are available.";

@Controller("ai")
@UseGuards(AuthGuard)
@ApiTags("AI")
@ApiBearerAuth()
export class AiController {
  constructor(
    private readonly contextFilter: ContextFilterService,
    private readonly geminiService: GeminiService,
    private readonly citations: CitationService,
    private readonly aiUseLog: AiUseLogService,
    private readonly legacyService: LegacyService,
    private readonly policyEvaluation: PolicyEvaluationService,
    @Inject(CHAIN_INTEGRITY) private readonly chainIntegrity: ChainIntegrityVerifier,
  ) {}

  @Post("ask")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "Ask a question grounded in policy-permitted entries" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["ownerUid", "question"], properties: { ownerUid: { type: "string", minLength: 1 }, question: { type: "string", minLength: 1, maxLength: 4000 }, promptCategory: { type: "string", maxLength: 100 } } } })
  async askQuestion(
    @Req() request: { uid: string },
    @Body(new ZodValidationPipe(aiAskSchema)) body: AiAskBody,
  ) {
    const startedAt = Date.now();
    const requesterUid = getAuthenticatedViewerUid(request);
    const modelName = GEMINI_MODEL_ID;
    let selectedEntries: Awaited<ReturnType<ContextFilterService["filterEntries"]>> = [];
    let legacyGrant = { active: true, released: false };
    let scanSize = 0;

    try {
      const ownerSnapshot = await getDb().collection("users").doc(body.ownerUid).get();
      if (!ownerSnapshot.exists || ownerSnapshot.data()?.role !== "owner") {
        throw new NotFoundException("Owner profile not found.");
      }
      await this.chainIntegrity.assertFirestoreChainValid(body.ownerUid);
      if (requesterUid !== body.ownerUid) {
        legacyGrant = await this.legacyService.getLegacyGrantState(requesterUid, body.ownerUid);
        if (!legacyGrant.active) {
          return this.denied(requesterUid, body, selectedEntries, modelName, startedAt, scanSize);
        }
      }

      const { entries, size, exceeded } = await this.getEntries(body.ownerUid);
      scanSize = size;
      if (exceeded) throw new Error("AI_ENTRY_SCAN_LIMIT_EXCEEDED");

      const requesterProfile = (await getDb().collection("users").doc(requesterUid).get()).data() ?? {};
      const askerIdentity = [requesterProfile.name, requesterProfile.handle, ...(Array.isArray(requesterProfile.aliases) ? requesterProfile.aliases : [])]
        .filter((value): value is string => typeof value === "string");

      selectedEntries = (await this.contextFilter.filterEntries(
        requesterUid,
        body.ownerUid,
        entries,
        legacyGrant.released === true,
      ));

      if (isAboutAskerQuestion(body.question)) {
        const matches = selectedEntries.filter((entry) => {
          const source = entries.find((candidate) => candidate.entryId === entry.entryId);
          return source !== undefined && matchesAskerIdentity(source, askerIdentity);
        });
        if (matches.length === 0) {
          return this.denied(requesterUid, body, [], modelName, startedAt, scanSize);
        }
        const answer = `There ${matches.length === 1 ? "is" : "are"} ${matches.length} permitted ${matches.length === 1 ? "entry" : "entries"} about you.`;
        await this.writeLog(requesterUid, body, matches, modelName, "success", startedAt, undefined, undefined, scanSize);
        return { answer, status: "success", error: null, citations: [], selectedEntryIds: [], accessLevels: {} };
      }

      const preReleaseLetter = requesterUid !== body.ownerUid && legacyGrant.active
        ? await this.findNamedPreReleaseLetter(
          body.question,
          requesterUid,
          body.ownerUid,
          entries,
          legacyGrant.released,
        )
        : undefined;
      if (preReleaseLetter) {
        const answer = `This letter opens on ${preReleaseLetter.date}.`;
        await this.writeLog(requesterUid, body, [], modelName, "denied", startedAt, undefined, undefined, scanSize);
        return { answer, status: "denied", error: { code: "NO_PERMITTED_ENTRIES", message: answer }, citations: [], selectedEntryIds: [], accessLevels: {} };
      }

      const relevantEntries = selectedEntries.filter((entry) => {
        const source = entries.find((candidate) => candidate.entryId === entry.entryId);
        return source !== undefined && this.isRelevant(body.question, source);
      });
      selectedEntries = relevantEntries;

      if (selectedEntries.length === 0) {
        return this.denied(requesterUid, body, selectedEntries, modelName, startedAt, scanSize);
      }

      selectedEntries = selectedEntries.slice(0, 20);
      const letter = selectedEntries.find((entry) => /\b(letter|message)\b/i.test(body.question)
        && (entry.title ?? "").length > 0);
      if (letter?.accessLevel === "full" && /\b(verbatim|exact|exact words|quote|letter)\b/i.test(body.question)) {
        const source = entries.find((candidate) => candidate.entryId === letter.entryId);
        const stored = source?.finalText ?? source?.originalText;
        if (typeof stored === "string") {
          const answer = stored;
          await this.writeLog(requesterUid, body, [letter], modelName, "success", startedAt, undefined, undefined, scanSize);
          return { answer, status: "success", error: null, citations: [letter.citation], selectedEntryIds: [letter.entryId], accessLevels: { [letter.entryId]: letter.accessLevel } };
        }
      }

      const result = await this.geminiService.answerQuestion(body.question, selectedEntries);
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
      if (error instanceof NotFoundException) throw error;
      const code = error instanceof GeminiServiceError
        ? error.code
        : "AI_BACKEND_ERROR";
      return {
        answer: "I cannot answer this request right now.",
        status: "error",
        error: {
          code,
          message: "The AI service could not complete the request.",
        },
        citations: [],
        selectedEntryIds: [],
        accessLevels: {},
      };
    }
  }

  private async getEntries(ownerUid: string): Promise<{ entries: CandidateEntry[]; size: number; exceeded: boolean }> {
    const snapshot = await getDb()
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isHidden", "==", false)
      .limit(AI_ENTRY_SCAN_LIMIT + 1)
      .get();

    const entries = snapshot.docs.map((document) => ({
      entryId: document.id,
      ...(document.data() as Omit<CandidateEntry, "entryId">),
    }));
    return { entries, size: snapshot.size, exceeded: snapshot.size > AI_ENTRY_SCAN_LIMIT };
  }

  private async findNamedPreReleaseLetter(
    question: string,
    requesterUid: string,
    ownerUid: string,
    entries: CandidateEntry[],
    released: boolean,
  ): Promise<{ date: string } | undefined> {
    if (!/\b(letter|message)\b/i.test(question)) return undefined;
    const matchingDates = new Set<string>();
    for (const entry of entries) {
      if (
        entry.entryType !== "LETTERENTRY"
        || entry.isDraft === true
        || entry.isHidden !== false
        || entry.recipientId !== requesterUid
        || !entry.title
        || !entry.releaseDate
      ) continue;

      const decision = await this.policyEvaluation.evaluatePreReleaseLetter({
        requesterUid,
        ownerUid,
        entry: {
          entryId: entry.entryId,
          title: entry.title,
          releaseDate: entry.releaseDate,
          people: entry.people,
          tags: entry.tags,
        },
        allowFrozenPolicy: released,
      });
      if (decision.allowed && decision.releaseDate) matchingDates.add(decision.releaseDate);
    }
    return matchingDates.size === 1 ? { date: [...matchingDates][0] } : undefined;
  }

  private isRelevant(question: string, entry: CandidateEntry): boolean {
    const topic = question.match(/\b(?:about|regarding|on)\s+([a-z][a-z -]{1,40})/i)?.[1]?.trim().toLowerCase();
    if (!topic) return true;
    const fields = [entry.title, entry.summary, ...(entry.tags ?? []), ...(entry.people ?? []), (entry as CandidateEntry & { journal?: string }).journal]
      .filter((value): value is string => typeof value === "string").map((value) => value.toLowerCase());
    const terms = topic.split(/\s+/).filter((term) => term.length > 2);
    return terms.some((term) => fields.some((field) => field.includes(term)));
  }

  private async denied(
    requesterUid: string,
    body: AiAskBody,
    entries: Awaited<ReturnType<ContextFilterService["filterEntries"]>>,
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
    entries: Awaited<ReturnType<ContextFilterService["filterEntries"]>>,
    modelName: string,
    responseStatus: "success" | "denied" | "error",
    startedAt: number,
    error?: unknown,
    tokenUsage?: unknown,
    scanSize = 0,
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
        error: error instanceof Error ? error.name : error ? "Unknown AI error" : undefined,
      });
    } catch {
      // Logging failure must not expose diary data or replace the safe AI response.
    }
  }
}
