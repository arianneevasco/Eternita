import { Inject, Injectable } from "@nestjs/common";
import { Type, type FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import { getDb } from "../config/firebase";
import { AccessDenied } from "../common/access-denied";
import { assertQuestionNamesUnambiguous } from "./question-name-resolver";
import { DiaryService } from "../diary/diary.service";
import { CHAIN_INTEGRITY, type ChainIntegrityVerifier } from "../diary/chain-integrity";
import { isReleaseDateReached } from "../diary/release-date";
import { isLetterReleaseDateReached } from "../diary/letter-release-date";
import { LegacyService } from "../legacy/legacy.service";
import { PolicyEvaluationService, type AccessLevel } from "../policy/policy-evaluation.service";
import { CitationService } from "./citation.service";
import { getHiddenEntryIds } from "../diary/entry-visibility";
import { ContextFilterService } from "./context-filter.service";
import { AI_ENTRY_SCAN_LIMIT, matchesAskerIdentity, type CandidateEntry, type PermittedEntry } from "./access-context";

export interface AiToolContext {
  /** Set by the authenticated controller; never accepted from model arguments. */
  requesterUid: string;
  /** Set by the authenticated controller; never accepted from model arguments. */
  ownerUid: string;
}

export const searchEntriesInputSchema = z.object({
  query: z.string().trim().max(500).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  aboutAsker: z.boolean().optional(),
}).strict();
export type SearchEntriesInput = z.infer<typeof searchEntriesInputSchema>;

export const checkAccessInputSchema = z.object({ entryId: z.string().trim().min(1).max(512) }).strict();
export type CheckAccessInput = z.infer<typeof checkAccessInputSchema>;

export const getEntryInputSchema = z.object({ entryId: z.string().trim().min(1).max(512) }).strict();
export type GetEntryInput = z.infer<typeof getEntryInputSchema>;

export type ToolAccessLevel = AccessLevel | "denied";

export interface CheckAccessOutput {
  entryId: string;
  accessLevel: ToolAccessLevel;
  citation?: string;
  entryDate?: string;
}

export interface ToolEntry extends CheckAccessOutput {
  accessLevel: AccessLevel;
  title?: string;
  summary?: string;
  content?: string;
  originalText?: string;
}

export interface AiToolExecution {
  output: Record<string, unknown>;
  /** Internal only: used for citations/logging and never sent as tool metadata. */
  permittedEntries: PermittedEntry[];
  scannedCount: number;
  /** Total permitted matches before the model-facing result limit is applied. */
  permittedEntryCount?: number;
}

export const AI_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_entries",
    description: "Search the authenticated asker's policy-permitted published diary entries. Returns only fields permitted by the active or released frozen policy. For full access, originalText contains the owner's exact submitted text and is the only source for direct quotations.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Optional search phrase. Search is restricted to fields the asker is permitted to see." },
        limit: { type: Type.INTEGER, minimum: 1, maximum: 50, description: "Maximum number of permitted matches (1-50)." },
        aboutAsker: { type: Type.BOOLEAN, description: "Use true only when asked whether the owner wrote about the authenticated asker." },
      },
    },
  },
  {
    name: "check_access",
    description: "Check the strongest access level for one entry using the owner's Prolog policy. Returns existence, summary, full, or denied; does not return entry text.",
    parameters: {
      type: Type.OBJECT,
      properties: { entryId: { type: Type.STRING, description: "Entry identifier returned by search_entries." } },
      required: ["entryId"],
    },
  },
  {
    name: "get_entry",
    description: "Fetch one entry only after checking the asker's grant, release date, visibility, and Prolog policy. Returns the strongest permitted projection; for full access, originalText is the exact submitted text and the only source for direct quotations. Otherwise returns denied.",
    parameters: {
      type: Type.OBJECT,
      properties: { entryId: { type: Type.STRING, description: "Entry identifier returned by search_entries." } },
      required: ["entryId"],
    },
  },
];

type ToolName = "search_entries" | "check_access" | "get_entry";
type ToolHandler = (context: AiToolContext, input: any) => Promise<AiToolExecution>;

@Injectable()
export class AiToolsService {
  private readonly registry: Record<ToolName, { schema: z.ZodTypeAny; execute: ToolHandler }>;

  constructor(
    private readonly diary: DiaryService,
    private readonly contextFilter: ContextFilterService,
    private readonly policyEvaluation: PolicyEvaluationService,
    private readonly legacy: LegacyService,
    private readonly citations: CitationService,
    @Inject(CHAIN_INTEGRITY) private readonly chainIntegrity: ChainIntegrityVerifier,
  ) {
    this.registry = {
      search_entries: { schema: searchEntriesInputSchema, execute: (context, input) => this.searchEntries(context, input) },
      check_access: { schema: checkAccessInputSchema, execute: (context, input) => this.checkAccessTool(context, input) },
      get_entry: { schema: getEntryInputSchema, execute: (context, input) => this.getEntryTool(context, input) },
    };
  }

  async execute(name: string, rawInput: unknown, context: AiToolContext): Promise<AiToolExecution> {
    if (!Object.prototype.hasOwnProperty.call(this.registry, name)) {
      throw new Error("Unknown AI tool.");
    }
    const tool = this.registry[name as ToolName];
    const input = tool.schema.parse(rawInput);
    return tool.execute(context, input);
  }

  getPolicyTextForPrompt(context: AiToolContext, allowFrozenPolicy = false): Promise<string | undefined> {
    return this.policyEvaluation.getPolicyTextForPrompt(context.ownerUid, allowFrozenPolicy);
  }

  async assertQuestionNamesUnambiguous(context: AiToolContext, question: string): Promise<void> {
    const db = getDb();
    const [ownerSnapshot, relatedSnapshot] = await Promise.all([
      db.collection("users").doc(context.ownerUid).get(),
      db.collection("users").where("ownerUid", "==", context.ownerUid).get(),
    ]);
    const profiles = new Map<string, { uid: string; name?: unknown; handle?: unknown; aliases?: unknown }>();
    if (ownerSnapshot.exists) {
      profiles.set(context.ownerUid, { ...ownerSnapshot.data(), uid: context.ownerUid });
    }
    for (const document of relatedSnapshot.docs) {
      profiles.set(document.id, { ...document.data(), uid: document.id });
    }
    assertQuestionNamesUnambiguous(question, [...profiles.values()]);
  }

  async findPreReleaseLetterDate(context: AiToolContext, question: string): Promise<string | undefined> {
    if (!/\b(letter|message)\b/i.test(question)) return undefined;
    await this.chainIntegrity.assertFirestoreChainValid(context.ownerUid);
    const hiddenIds = await getHiddenEntryIds(context.ownerUid);
    const snapshot = await getDb().collection("users").doc(context.ownerUid).collection("entries")
      .where("isDraft", "==", false).limit(AI_ENTRY_SCAN_LIMIT + hiddenIds.size + 1).get();
    if (snapshot.size > AI_ENTRY_SCAN_LIMIT + hiddenIds.size) throw new Error("AI_ENTRY_SCAN_LIMIT_EXCEEDED");

    const grant = await this.getGrant(context);
    if (context.requesterUid !== context.ownerUid && !grant.active) return undefined;
    const profile = (await getDb().collection("users").doc(context.requesterUid).get()).data() ?? {};
    const identities = [profile.name, profile.handle, ...(Array.isArray(profile.aliases) ? profile.aliases : [])]
      .filter((value): value is string => typeof value === "string");
    const matches: string[] = [];
    for (const document of snapshot.docs) {
      const entry = document.data() as CandidateEntry;
      if (entry.recordType === "tombstone" || hiddenIds.has(document.id)
        || entry.entryType !== "LETTERENTRY" || entry.isHidden !== false || entry.recipientId !== context.requesterUid
        || !entry.title || !entry.releaseDate) continue;
      const decision = await this.policyEvaluation.evaluatePreReleaseLetter({
        requesterUid: context.requesterUid,
        ownerUid: context.ownerUid,
        entry: { entryId: document.id, title: entry.title, releaseDate: entry.releaseDate, people: entry.people, tags: entry.tags },
        allowFrozenPolicy: grant.released,
      });
      if (decision.allowed && decision.releaseDate) matches.push(decision.releaseDate);
    }
    const dates = [...new Set(matches)];
    return dates.length === 1 ? dates[0] : undefined;
  }

  private async searchEntries(context: AiToolContext, input: SearchEntriesInput): Promise<AiToolExecution> {
    await this.chainIntegrity.assertFirestoreChainValid(context.ownerUid);
    const grant = await this.getGrant(context);
    if (context.requesterUid !== context.ownerUid && !grant.active) {
      return { output: { entries: [] }, permittedEntries: [], scannedCount: 0, permittedEntryCount: 0 };
    }

    const hiddenIds = await getHiddenEntryIds(context.ownerUid);
    const snapshot = await getDb().collection("users").doc(context.ownerUid).collection("entries")
      .where("isHidden", "==", false).where("isDraft", "==", false)
      .limit(AI_ENTRY_SCAN_LIMIT + hiddenIds.size + 1).get();
    const candidates: CandidateEntry[] = snapshot.docs.map((document) => ({
      entryId: document.id,
      ...(document.data() as Omit<CandidateEntry, "entryId">),
    })).filter((entry) => entry.recordType !== "tombstone" && !hiddenIds.has(entry.entryId));
    if (candidates.length > AI_ENTRY_SCAN_LIMIT) throw new Error("AI_ENTRY_SCAN_LIMIT_EXCEEDED");
    let permitted = await this.contextFilter.filterEntries(
      context.requesterUid,
      context.ownerUid,
      candidates,
      grant.released,
    );

    if (input.aboutAsker && context.requesterUid !== context.ownerUid) {
      const profile = (await getDb().collection("users").doc(context.requesterUid).get()).data() ?? {};
      const identities = [profile.name, profile.handle, ...(Array.isArray(profile.aliases) ? profile.aliases : [])]
        .filter((value): value is string => typeof value === "string");
      const allowedIds = new Set(candidates.filter((entry) => matchesAskerIdentity(entry, identities)).map((entry) => entry.entryId));
      permitted = permitted.filter((entry) => allowedIds.has(entry.entryId));
    } else if (input.query) {
      const topic = input.query.match(/\b(?:about|regarding|on)\s+([a-z][a-z -]{1,40})/i)?.[1];
      const terms = topic?.toLocaleLowerCase().split(/\s+/).filter((term) => term.length > 2) ?? [];
      if (terms.length) {
        permitted = permitted.filter((entry) => {
          const allowedText = [entry.citation, entry.entryDate, entry.title, entry.summary, entry.content]
            .filter((value): value is string => typeof value === "string").join(" ").toLocaleLowerCase();
          return terms.some((term) => allowedText.includes(term));
        });
      }
    }

    const permittedEntryCount = permitted.length;
    const returnedEntries = permitted.slice(0, input.limit ?? 20);
    return {
      output: { entries: returnedEntries },
      permittedEntries: returnedEntries,
      scannedCount: candidates.length,
      permittedEntryCount,
    };
  }

  private async checkAccessTool(context: AiToolContext, input: CheckAccessInput): Promise<AiToolExecution> {
    const result = await this.checkAccess(context, input.entryId);
    const { permittedEntry: _internal, ...output } = result;
    return {
      output: result.accessLevel === "denied" ? { entryId: input.entryId, accessLevel: "denied" } : output,
      permittedEntries: [],
      scannedCount: 0,
    };
  }

  private async getEntryTool(context: AiToolContext, input: GetEntryInput): Promise<AiToolExecution> {
    const checked = await this.checkAccess(context, input.entryId);
    if (checked.accessLevel === "denied") {
      return { output: { entryId: input.entryId, accessLevel: "denied" }, permittedEntries: [], scannedCount: 0 };
    }

    try {
      const projection = await this.diary.getEntryForViewer(
        context.requesterUid, context.ownerUid, input.entryId, checked.accessLevel,
      );
      if (projection.accessGranted !== true) {
        return { output: { entryId: input.entryId, accessLevel: "denied" }, permittedEntries: [], scannedCount: 0 };
      }
      const permittedEntry = checked.permittedEntry!;
      const result: ToolEntry = {
        entryId: input.entryId,
        accessLevel: checked.accessLevel,
        citation: permittedEntry.citation,
        ...(permittedEntry.entryDate ? { entryDate: permittedEntry.entryDate } : {}),
        ...(checked.accessLevel !== "existence" && typeof (projection as any).title === "string" ? { title: (projection as any).title } : {}),
        ...(checked.accessLevel === "summary" && typeof (projection as any).summary === "string" ? { summary: (projection as any).summary } : {}),
        ...(checked.accessLevel === "full" && typeof (projection as any).content === "string" ? { content: (projection as any).content } : {}),
        ...(checked.accessLevel === "full" && typeof permittedEntry.originalText === "string" ? { originalText: permittedEntry.originalText } : {}),
      };
      return { output: result as unknown as Record<string, unknown>, permittedEntries: [permittedEntry], scannedCount: 1 };
    } catch (error) {
      if (error instanceof AccessDenied) {
        return { output: { entryId: input.entryId, accessLevel: "denied" }, permittedEntries: [], scannedCount: 0 };
      }
      throw error;
    }
  }

  private async checkAccess(context: AiToolContext, entryId: string): Promise<CheckAccessOutput & { permittedEntry?: PermittedEntry }> {
    await this.chainIntegrity.assertFirestoreChainValid(context.ownerUid);
    const entry = await this.diary.getEntry(context.ownerUid, entryId) as CandidateEntry | null;
    if (!entry || entry.isHidden !== false || entry.isDraft !== false) return { entryId, accessLevel: "denied" };
    if ((await getHiddenEntryIds(context.ownerUid)).has(entryId)) return { entryId, accessLevel: "denied" };

    const isLetter = entry.entryType === "LETTERENTRY" || entry.entryType === "LETTEROFWISHES";
    const releasedByDate = isLetter
      ? isLetterReleaseDateReached(entry.releaseDate)
      : isReleaseDateReached(entry.releaseDate);
    if (!releasedByDate) return { entryId, accessLevel: "denied" };

    const grant = await this.getGrant(context);
    if (context.requesterUid !== context.ownerUid && !grant.active) return { entryId, accessLevel: "denied" };

    let accessLevel: AccessLevel | undefined;
    if (context.requesterUid === context.ownerUid) {
      accessLevel = "full";
    } else {
      for (const requestedAccess of ["full", "summary", "existence"] as const) {
        const decision = await this.policyEvaluation.evaluateAccess({
          requesterUid: context.requesterUid,
          ownerUid: context.ownerUid,
          entryId,
          requestedAccess,
          releaseDate: entry.releaseDate,
          ...(isLetter ? { entryType: entry.entryType } : {}),
          entry: { entryId, title: entry.title, people: entry.people, tags: entry.tags },
          allowFrozenPolicy: grant.released,
        });
        if (decision.allowed) {
          accessLevel = requestedAccess;
          break;
        }
        if (decision.reason === "Access could not be evaluated.") break;
      }
    }

    if (!accessLevel) return { entryId, accessLevel: "denied" };
    const permittedEntry: PermittedEntry = {
      entryId,
      ...(entry.entryDate ? { entryDate: entry.entryDate } : {}),
      accessLevel,
      citation: this.citations.formatEntryCitation(entry, accessLevel),
      ...(accessLevel !== "existence" ? { title: entry.title } : {}),
      ...(accessLevel === "summary" ? { summary: entry.summary } : {}),
      ...(accessLevel === "full" ? {
        summary: entry.summary,
        content: entry.finalText ?? entry.originalText,
        ...(typeof entry.originalText === "string" ? { originalText: entry.originalText } : {}),
      } : {}),
      ...(accessLevel === "full" && typeof entry.mood === "number" ? { moodRating: entry.mood } : {}),
      ...(accessLevel === "full" && typeof entry.isFavorite === "boolean" ? { isFavorite: entry.isFavorite } : {}),
    };
    return { entryId, accessLevel, citation: permittedEntry.citation, entryDate: entry.entryDate, permittedEntry };
  }

  private async getGrant(context: AiToolContext): Promise<{ active: boolean; released: boolean }> {
    if (context.requesterUid === context.ownerUid) return { active: true, released: false };
    return this.legacy.getLegacyGrantState(context.requesterUid, context.ownerUid);
  }
}
