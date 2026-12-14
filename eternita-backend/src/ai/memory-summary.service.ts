import { Injectable } from "@nestjs/common";
import { getDb } from "../config/firebase";
import { getHiddenEntryIds } from "../diary/entry-visibility";
import { LegacyService } from "../legacy/legacy.service";
import { AI_ENTRY_SCAN_LIMIT, type CandidateEntry, type PermittedEntry } from "./access-context";
import { AiUseLogService } from "./ai-use-log.service";
import { hashPrompt } from "./ai-log";
import { CitationService } from "./citation.service";
import { ContextFilterService } from "./context-filter.service";
import { GeminiService, type MemorySummaryKind } from "./gemini.service";
import { GEMINI_MODEL_ID } from "./gemini.config";
import { selectMonthlyEntries } from "./memory-summary-selection";
import { getManilaMonthPeriod, getManilaWeekPeriod, type SummaryPeriod } from "./memory-summary-period";
import { Inject } from "@nestjs/common";
import { CHAIN_INTEGRITY, type ChainIntegrityVerifier } from "../diary/chain-integrity";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

export { getManilaMonthPeriod, getManilaWeekPeriod } from "./memory-summary-period";
export { selectMonthlyEntries } from "./memory-summary-selection";

export const SUMMARY_CANDIDATE_LIMIT = AI_ENTRY_SCAN_LIMIT;
const NOTHING_TO_SUMMARIZE = CLIENT_MESSAGES.NOTHING_TO_SUMMARIZE;
const SUMMARY_ERROR = CLIENT_MESSAGES.SUMMARY_REQUEST_FAILED;

@Injectable()
export class MemorySummaryService {
  constructor(
    private readonly contextFilter: ContextFilterService,
    private readonly gemini: GeminiService,
    private readonly citations: CitationService,
    private readonly logs: AiUseLogService,
    private readonly legacy: LegacyService,
    @Inject(CHAIN_INTEGRITY) private readonly chainIntegrity: ChainIntegrityVerifier,
  ) {}

  summarizeWeekly(requesterUid: string, ownerUid: string, weekOf: string) {
    return this.summarize(requesterUid, ownerUid, "weekly", getManilaWeekPeriod(weekOf));
  }

  summarizeMonthly(requesterUid: string, ownerUid: string, month: string) {
    return this.summarize(requesterUid, ownerUid, "monthly", getManilaMonthPeriod(month));
  }

  summarizeLifeStory(requesterUid: string, ownerUid: string) {
    return this.summarize(requesterUid, ownerUid, "life-story", null);
  }

  private async summarize(
    requesterUid: string,
    ownerUid: string,
    kind: MemorySummaryKind,
    period: SummaryPeriod | null,
  ) {
    const startedAt = Date.now();
    const operation = kind === "weekly" ? "weekly_summary" : kind === "monthly" ? "monthly_summary" : "life_story_summary";
    let scanSize = 0;
    let selected: PermittedEntry[] = [];
    try {
      const ownerSnapshot = await getDb().collection("users").doc(ownerUid).get();
      if (!ownerSnapshot.exists || ownerSnapshot.data()?.role !== "owner") {
        return this.nothing(requesterUid, operation, period, startedAt, scanSize);
      }
      await this.chainIntegrity.assertFirestoreChainValid(ownerUid);

      let released = false;
      if (requesterUid !== ownerUid) {
        const grant = await this.legacy.getLegacyGrantState(requesterUid, ownerUid);
        if (!grant.active) return this.nothing(requesterUid, operation, period, startedAt, scanSize);
        released = grant.released;
      }

      const { candidates, size, exceeded } = await this.getCandidates(ownerUid, kind, period);
      scanSize = size;
      if (exceeded) throw new Error("AI_ENTRY_SCAN_LIMIT_EXCEEDED");
      if (candidates.length === 0) return this.nothing(requesterUid, operation, period, startedAt, scanSize);

      const permitted = await this.contextFilter.filterEntries(requesterUid, ownerUid, candidates, released);
      selected = permitted.filter((entry) => entry.accessLevel === "full");
      if (kind === "monthly") selected = selectMonthlyEntries(selected, candidates);
      if (selected.length === 0) return this.nothing(requesterUid, operation, period, startedAt, scanSize);

      const result = await this.gemini.summarizeEntries(kind, selected);
      const summary = this.citations.ensureCitations(result.answer, selected);
      await this.writeLog(requesterUid, operation, selected, result.modelName, "success", period, startedAt, scanSize, result.tokenUsage);
      return {
        summary,
        status: "success" as const,
        error: null,
        citations: selected.map((entry) => entry.citation),
        period,
      };
    } catch (error) {
      await this.writeLog(requesterUid, operation, selected, GEMINI_MODEL_ID, "error", period, startedAt, scanSize, undefined, error);
      return {
        summary: SUMMARY_ERROR,
        status: "error" as const,
        error: { code: "AI_BACKEND_ERROR", message: CLIENT_MESSAGES.AI_REQUEST_FAILED },
        citations: [],
        period,
      };
    }
  }

  private async getCandidates(
    ownerUid: string,
    kind: MemorySummaryKind,
    period: SummaryPeriod | null,
  ): Promise<{ candidates: CandidateEntry[]; size: number; exceeded: boolean }> {
    let query: FirebaseFirestore.Query = getDb()
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isHidden", "==", false)
      .where("isDraft", "==", false);
    if (kind === "life-story") query = query.where("isFavorite", "==", true);
    if (period) query = query.where("entryDate", ">=", period.startDate).where("entryDate", "<=", period.endDate);

    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const snapshot = await query.limit(SUMMARY_CANDIDATE_LIMIT + hiddenIds.size + 1).get();
    const candidates = snapshot.docs.map((document) => ({
      ...(document.data() as Omit<CandidateEntry, "entryId">),
      entryId: document.id,
    })).filter((entry) => entry.recordType !== "tombstone" && !hiddenIds.has(entry.entryId))
      .sort((left, right) =>
      (left.entryDate ?? "").localeCompare(right.entryDate ?? "") || left.entryId.localeCompare(right.entryId));
    return {
      candidates: candidates.slice(0, SUMMARY_CANDIDATE_LIMIT + 1),
      size: candidates.length,
      exceeded: candidates.length > SUMMARY_CANDIDATE_LIMIT,
    };
  }

  private async nothing(
    requesterUid: string,
    operation: "weekly_summary" | "monthly_summary" | "life_story_summary",
    period: SummaryPeriod | null,
    startedAt: number,
    scanSize: number,
  ) {
    await this.writeLog(requesterUid, operation, [], GEMINI_MODEL_ID, "denied", period, startedAt, scanSize);
    return { summary: NOTHING_TO_SUMMARIZE, status: "nothing_to_summarize" as const, error: null, citations: [], period };
  }

  private async writeLog(
    authenticatedUserUid: string,
    operation: "weekly_summary" | "monthly_summary" | "life_story_summary",
    entries: PermittedEntry[],
    modelName: string,
    responseStatus: "success" | "denied" | "error",
    period: SummaryPeriod | null,
    startedAt: number,
    scanSize: number,
    tokenUsage?: unknown,
    error?: unknown,
  ): Promise<void> {
    try {
      await this.logs.writeLog({
        authenticatedUserUid,
        requestTimestamp: new Date(),
        promptCategory: "general",
        promptLength: 0,
        promptHash: hashPrompt(""),
        tokenUsage,
        selectedEntryIds: entries.map((entry) => entry.entryId),
        accessLevels: Object.fromEntries(entries.map((entry) => [entry.entryId, entry.accessLevel])),
        modelName,
        responseStatus,
        latencyMs: Date.now() - startedAt,
        scanSize,
        error: error instanceof Error ? error.name : undefined,
        operation,
        period,
      });
    } catch {
      // As in /ai/ask, an audit-log outage must not replace a safe response.
    }
  }
}
