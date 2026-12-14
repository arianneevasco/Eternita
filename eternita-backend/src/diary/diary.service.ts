import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AccessDenied } from "../common/access-denied";
import { getDb } from "../config/firebase";
import { PolicyEvaluationService } from "../policy/policy-evaluation.service";
import { PolicyStorageService } from "../policy/policy-storage.service";
import { CreateEntryDto, EditEntryDto, FutureMessageDto, EditFutureMessageDto } from "./dto";
import { isReleaseDateReached } from "./release-date";
import { isLetterReleaseDateReached, LETTER_RELEASE_CLOCK } from "./letter-release-date";
import { Inject } from "@nestjs/common";
import {
  calculateHideTombstoneHash,
  calculateVersionedEntryHash,
} from "./entry-hash";
import { getHiddenEntryIds } from "./entry-visibility";
import { createDiaryModelEntry } from "../domain/entry-model";
import { Owner } from "../domain/Owner";
import { Vault } from "../domain/Vault";
import { LegacyService } from "../legacy/legacy.service";
import { MoodCalendarQueryDto } from "./mood-calendar-query.dto";
import { getWritingModeStrategy, isWritingMode, resolveWritingMode } from "../pipeline/writing-modes";
import { CHAIN_INTEGRITY, type ChainIntegrityVerifier, verifyFirestoreChain } from "./chain-integrity";
import { writeActivityInTransaction } from "../activity/activity.service";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

type DiaryCreateInput = CreateEntryDto & {
  entryType?: string;
  releaseDate?: string;
  recipientId?: string;
  isReleased?: boolean;
};

@Injectable()
export class DiaryService {
  constructor(
    private readonly policyEvaluation: PolicyEvaluationService,
    private readonly legacyService: LegacyService,
    @Inject(CHAIN_INTEGRITY) private readonly chainIntegrity: ChainIntegrityVerifier,
    @Inject(LETTER_RELEASE_CLOCK) private readonly clock: () => Date = () => new Date(),
    @Inject(PolicyStorageService) private readonly policyStorage?: PolicyStorageService,
  ) {}

  private get db() {
    return getDb();
  }

  async createFutureMessage(ownerUid: string, dto: FutureMessageDto) {
    const data = await this.createEntry(ownerUid, {
      ...dto,
      isDraft: true,
      entryType: "LETTERENTRY",
      isReleased: false,
    });
    return data;
  }

  async listFutureMessages(ownerUid: string) {
    const snapshot = await this.db.collection("users").doc(ownerUid).collection("entries")
      .where("entryType", "==", "LETTERENTRY").orderBy("createdAt", "desc").get();
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    return snapshot.docs
      .filter((document) => !hiddenIds.has(document.id) && document.data().isHidden !== true)
      .map((document) => ({ ...document.data(), entryId: document.id }));
  }

  async editFutureMessage(ownerUid: string, entryId: string, dto: EditFutureMessageDto) {
    const entry = await this.getEntry(ownerUid, entryId);
    if (!entry || entry.entryType !== "LETTERENTRY") throw new NotFoundException(CLIENT_MESSAGES.FUTURE_MESSAGE_NOT_FOUND);
    return this.editEntry(ownerUid, ownerUid, entryId, dto as EditEntryDto);
  }

  async publishFutureMessage(ownerUid: string, entryId: string) {
    const entry = await this.getEntry(ownerUid, entryId);
    if (!entry || entry.entryType !== "LETTERENTRY") throw new NotFoundException(CLIENT_MESSAGES.FUTURE_MESSAGE_NOT_FOUND);
    return this.publishDraft(ownerUid, ownerUid, entryId);
  }

  async createEntry(ownerUid: string, dto: DiaryCreateInput) {
    const policyDefault = await resolveWritingMode(async () => {
      const policy = await this.policyStorage?.getActivePolicy(ownerUid);
      return (policy as { compiledPolicy?: { defaultMode?: unknown } } | null)?.compiledPolicy?.defaultMode;
    });
    // Use the owner's policy default only when this request does not provide a valid per-entry override.
    const writingMode = isWritingMode(dto.writingMode) ? dto.writingMode : policyDefault;
    const entryReference = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .doc();
    const modelEntry = createDiaryModelEntry({
      entryId: entryReference.id,
      entryDate: dto.entryDate,
      originalText: dto.originalText,
      tags: dto.tags,
      mood: dto.mood,
      entryType: dto.entryType,
      releaseDate: dto.releaseDate,
      recipientId: dto.recipientId,
    });
    const modeResult = getWritingModeStrategy(writingMode).apply(modelEntry.text);
    const ownerReference = this.db.collection("users").doc(ownerUid);
    const isDraft = dto.isDraft ?? true;
    if (!isDraft) {
      await this.chainIntegrity.assertFirestoreChainValid(ownerUid);
    }
    const publishedEntries = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isDraft", "==", false)
      .orderBy("sequence", "desc")
      .limit(1);

    return this.db.runTransaction(async (transaction) => {
      const now = new Date();
      const ownerSnapshot = await transaction.get(ownerReference);
      if (!ownerSnapshot.exists) {
        throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_EDIT_ENTRY);
      }
      const ownerData = ownerSnapshot.data() ?? {};
      const ownerModel = new Owner(
        ownerUid,
        typeof ownerData.email === "string" ? ownerData.email : "",
        typeof ownerData.displayName === "string"
          ? ownerData.displayName
          : typeof ownerData.name === "string" ? ownerData.name : "",
      );
      const vaultModel = new Vault(ownerUid, ownerModel.id);
      ownerModel.createVault(vaultModel);
      vaultModel.addEntry({
        id: modelEntry.id,
        title: dto.title,
        content: modelEntry.text,
        tags: modelEntry.tags,
        mentionedPeople: dto.people ?? [],
      });
      const [vaultEntry] = vaultModel.getEntriesForOwner();
      let previousHash = "GENESIS";
      let sequence: number | undefined;
      let publishedAt: Date | undefined;
      let entryHash = "GENESIS";

      if (!isDraft) {
        const lastEntriesSnapshot = await transaction.get(publishedEntries);
        const lastEntry = lastEntriesSnapshot.empty
          ? undefined
          : lastEntriesSnapshot.docs[0].data() as Record<string, any>;
        previousHash = lastEntry?.entryHash ?? "GENESIS";
        sequence = (lastEntry?.sequence ?? ownerSnapshot.data()?.lastSeq ?? 0) + 1;
        publishedAt = now;
        entryHash = calculateVersionedEntryHash({
          previousHash,
          ownerUid,
          entryId: entryReference.id,
          title: dto.title,
          content: modelEntry.text,
          suggestedText: modeResult.suggestedText,
          publishedAt,
        });
      }

      const entryData = {
        ...dto,
        ownerUid,
        recordType: "entry",
        entryId: vaultEntry.id,
        entryDate: modelEntry.date,
        originalText: vaultEntry.content,
        tags: [...vaultEntry.tags],
        writingMode,
        isFavorite: false,
        people: dto.people ?? [],
        isDraft,
        finalText: modeResult.finalText,
        ...(modeResult.suggestedText === undefined
          ? {}
          : { suggestedText: modeResult.suggestedText }),
        isHidden: false,
        currentVersion: 1,
        previousHash,
        entryHash,
        ...(!isDraft ? { hashVersion: 2 } : {}),
        createdAt: now,
        updatedAt: now,
        ...(publishedAt ? { publishedAt, sequence } : {}),
      };

      if ((entryData as any).entryType === "LETTERENTRY") {
        const duplicates = await transaction.get(entryReference.parent
          .where("entryType", "==", "LETTERENTRY")
          .where("recipientId", "==", (entryData as any).recipientId)
          .where("title", "==", entryData.title));
        if (duplicates.docs.length) throw new ConflictException({ code: "DUPLICATE_LETTER_TITLE_RECIPIENT", message: CLIENT_MESSAGES.DUPLICATE_LETTER });
        const legacyItems = await transaction.get(this.db.collection("users").doc(ownerUid).collection("legacyItems")
          .where("itemType", "==", "LETTEROFWISHES").where("title", "==", entryData.title));
        for (const item of legacyItems.docs) {
          const link = await transaction.get(item.ref.collection("recipients").doc((entryData as any).recipientId));
          if (link.exists && link.data()?.active === true) throw new ConflictException({ code: "DUPLICATE_LETTER_TITLE_RECIPIENT", message: CLIENT_MESSAGES.DUPLICATE_LETTER });
        }
      }

      transaction.create(entryReference, entryData);
      if ((entryData as any).entryType === "LETTERENTRY") {
        const activityReference = this.db.collection("users").doc(ownerUid).collection("activity").doc();
        transaction.create(activityReference, {
          activityId: activityReference.id, ownerUid, actorUid: ownerUid,
          action: "futureMessageCreated", createdAt: now,
          entryId: entryReference.id, recipientId: (entryData as any).recipientId,
        });
      } else {
        writeActivityInTransaction(transaction, ownerUid, ownerUid, {
          action: "diaryEntryCreated", details: { entryId: entryReference.id },
        }, now, this.db);
      }
      if (!isDraft && sequence !== undefined) {
        transaction.set(ownerReference, { lastSeq: sequence, lastHash: entryHash }, { merge: true });
      }
      return entryData;
    });
  }

  async listEntries(ownerUid: string, journal?: string) {
    const snapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isHidden", "==", false)
      .orderBy("createdAt", "desc")
      .get();

    const entries: Array<Record<string, any>> = snapshot.docs.map((document) => ({
      ...document.data(),
      entryId: document.id,
    }));
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const visibleEntries = entries.filter((entry) => !hiddenIds.has(entry.entryId));
    return journal === undefined
    ? visibleEntries
    : visibleEntries.filter((entry) => entry.journal === journal);
  }

  async listConstellationEntries(ownerUid: string, personHandle: string, requesterUid: string = ownerUid) {
    const entries = await this.listEntries(ownerUid);
    const permittedEntries: Array<Record<string, any>> = [];
    for (const entry of entries) {
      if (
        entry.isDraft === true
        || entry.isHidden === true
        || !Array.isArray(entry.people)
        || !entry.people.includes(personHandle)
      ) {
        continue;
      }
      if (requesterUid !== ownerUid) {
        try {
          await this.getEntryForViewer(requesterUid, ownerUid, entry.entryId, "existence");
        } catch {
          continue;
        }
      }
      permittedEntries.push(entry);
      if (permittedEntries.length === 12) break;
    }
    return permittedEntries.map((entry) => ({
        entryId: entry.entryId,
        title: requesterUid === ownerUid ? (entry.title ?? null) : null,
        entryDate: requesterUid === ownerUid ? (entry.entryDate ?? null) : null,
        entryTime: requesterUid === ownerUid ? (entry.entryTime ?? null) : null,
        journal: requesterUid === ownerUid ? (entry.journal ?? null) : null,
        mood: requesterUid === ownerUid ? (entry.mood ?? null) : null,
        people: requesterUid === ownerUid && Array.isArray(entry.people) ? entry.people : [],
        tags: requesterUid === ownerUid && Array.isArray(entry.tags) ? entry.tags : [],
      }));
  }

  async listJournals(ownerUid: string): Promise<{ journals: string[] }> {
    const entries = await this.listEntries(ownerUid);
    const journals = [...new Set(entries
      .map((entry) => entry.journal)
      .filter((journal): journal is string => typeof journal === "string" && journal.length > 0))];
    return { journals };
  }

  async listMoodCalendar(ownerUid: string, query: MoodCalendarQueryDto) {
    const snapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isHidden", "==", false)
      .orderBy("createdAt", "desc")
      .get();

    const visibleEntries: Array<Record<string, any>> = snapshot.docs
      .map((document): Record<string, any> => ({ entryId: document.id, ...document.data() }))
      .filter((entry) => entry.recordType !== "tombstone")
      .filter((entry) => entry.isHidden === false)
      .filter((entry) => typeof entry.entryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate))
      .filter((entry) => Number.isInteger(entry.mood) && entry.mood >= 1 && entry.mood <= 5)
      .filter((entry) => query.startDate === undefined || entry.entryDate >= query.startDate)
      .filter((entry) => query.endDate === undefined || entry.entryDate <= query.endDate)
      .filter((entry) => query.journal === undefined || entry.journal === query.journal);
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const permittedEntries = visibleEntries.filter((entry) => !hiddenIds.has(entry.entryId));

    const groups = new Map<string, Array<{ entryId: string; mood: number; journal: string | null; entryTime: string | null; createdAt: string | null }>>();
    for (const entry of permittedEntries) {
      const date = entry.entryDate as string;
      const entries = groups.get(date) ?? [];
      const createdAt = entry.createdAt && typeof entry.createdAt.toDate === "function"
        ? entry.createdAt.toDate().toISOString()
        : entry.createdAt instanceof Date
          ? entry.createdAt.toISOString()
          : typeof entry.createdAt === "string"
            ? entry.createdAt
            : null;
      entries.push({
        entryId: entry.entryId,
        mood: entry.mood as number,
        journal: typeof entry.journal === "string" ? entry.journal : null,
        entryTime: typeof entry.entryTime === "string" ? entry.entryTime : null,
        createdAt,
      });
      groups.set(date, entries);
    }

    const days = [...groups.entries()]
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([date, entries]) => ({ date, entries }));

    return { days, totalEntries: permittedEntries.length };
  }

  async getMoodInsights(ownerUid: string) {
    const snapshot = await this.db.collection("users").doc(ownerUid).collection("entries")
      .where("isHidden", "==", false).where("isDraft", "==", false).get();
    const entries = snapshot.docs
      .map((document): Record<string, any> => ({ entryId: document.id, ...document.data() }))
      .filter((entry) => entry.recordType !== "tombstone")
      .filter((entry) => entry.isHidden === false && entry.isDraft === false)
      .filter((entry) => typeof entry.entryDate === "string" && isValidDateOnly(entry.entryDate));
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const visibleEntries = entries.filter((entry) => !hiddenIds.has(entry.entryId));

    const monthTotals = new Map<string, { total: number; count: number }>();
    const weekdayTotals = new Map<number, number>();
    for (const entry of visibleEntries) {
      const date = entry.entryDate as string;
      const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
      weekdayTotals.set(weekday, (weekdayTotals.get(weekday) ?? 0) + 1);

      if (Number.isInteger(entry.mood) && entry.mood >= 1 && entry.mood <= 5) {
        const month = date.slice(0, 7);
        const totals = monthTotals.get(month) ?? { total: 0, count: 0 };
        totals.total += entry.mood;
        totals.count += 1;
        monthTotals.set(month, totals);
      }
    }

    const monthlyAverages = [...monthTotals.entries()]
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([month, totals]) => ({
        month,
        averageMood: Math.round((totals.total / totals.count) * 100) / 100,
        entryCount: totals.count,
      }));
    const bestCount = Math.max(0, ...weekdayTotals.values());
    const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const bestWeekday = {
      weekdays: bestCount === 0
        ? []
        : [...weekdayTotals.entries()]
          .filter(([, count]) => count === bestCount)
          .map(([weekday]) => weekdayNames[weekday]),
      entryCount: bestCount,
    };

    return { monthlyAverages, bestWeekday };
  }

  async listOnThisDay(ownerUid: string, referenceDate = new Date().toISOString().slice(0, 10)) {
    const snapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isHidden", "==", false)
      .orderBy("createdAt", "desc")
      .get();

    const entries = snapshot.docs
      .map((document): Record<string, any> => ({ entryId: document.id, ...document.data() }))
      .filter((entry) => entry.recordType !== "tombstone")
      .filter((entry) => entry.isHidden === false)
      .filter((entry) => typeof entry.entryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate))
      .filter((entry) => entry.entryDate < referenceDate)
      .filter((entry) => entry.entryDate.slice(5) === referenceDate.slice(5))
      .sort((left, right) => right.entryDate.localeCompare(left.entryDate));
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const visibleEntries = entries.filter((entry) => !hiddenIds.has(entry.entryId));

    const items = visibleEntries.map((entry) => ({
      entryId: entry.entryId as string,
      title: typeof entry.title === "string" ? entry.title : null,
      entryDate: entry.entryDate as string,
      entryTime: typeof entry.entryTime === "string" ? entry.entryTime : null,
      journal: typeof entry.journal === "string" ? entry.journal : null,
      mood: Number.isInteger(entry.mood) && entry.mood >= 1 && entry.mood <= 5 ? entry.mood as number : null,
      createdAt: serializeTimestamp(entry.createdAt),
    }));

    return { date: referenceDate, entries: items, totalEntries: items.length };
  }

  async getEntry(ownerUid: string, entryId: string): Promise<Record<string, any> | null> {
    const entrySnapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .doc(entryId)
      .get();

    if (!entrySnapshot.exists) {
      return null;
    }

    const data = entrySnapshot.data() as Record<string, any>;
    if (data.recordType === "tombstone") return null;
    return { entryId: entrySnapshot.id, ...data };
  }

  async editEntry(requesterUid: string, ownerUid: string, entryId: string, dto: EditEntryDto) {
    if (requesterUid !== ownerUid) {
      throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_EDIT_ENTRY);
    }
    const entryReference = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .doc(entryId);
    const versionReference = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("versions")
      .doc(entryId)
      .collection("versions")
      .doc();

    return this.db.runTransaction(async (transaction) => {
      const entrySnapshot = await transaction.get(entryReference);
      if (!entrySnapshot.exists) {
        throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_EDIT_ENTRY);
      }

      const currentEntry = entrySnapshot.data() as Record<string, any>;
      if (currentEntry.isDraft !== true) {
        throw new ConflictException(CLIENT_MESSAGES.PUBLISHED_ENTRY_EDIT);
      }

      const originalText = dto.originalText ?? currentEntry.originalText;
      const writingMode = isWritingMode(currentEntry.writingMode)
        ? currentEntry.writingMode
        : "verbatim";
      const modeResult = getWritingModeStrategy(writingMode).apply(originalText);
      const entryDate = dto.entryDate ?? currentEntry.entryDate;
      const tags = dto.tags ?? currentEntry.tags;
      const mood = dto.mood ?? currentEntry.mood;
      if (
        typeof entryDate !== "string" ||
        !Array.isArray(tags) ||
        !tags.every((tag) => typeof tag === "string") ||
        !Number.isInteger(mood) ||
        mood < 1 ||
        mood > 5
      ) {
        throw new ConflictException(CLIENT_MESSAGES.INVALID_STORED_ENTRY);
      }
      createDiaryModelEntry({
        ...currentEntry,
        ...dto,
        entryId,
        entryDate,
        originalText,
        tags,
        mood,
      });

      const nextVersion = (currentEntry.currentVersion ?? 1) + 1;
      const now = new Date();
      if (currentEntry.entryType === "LETTERENTRY") {
        const nextTitle = (dto as any).title ?? currentEntry.title;
        const nextRecipientId = (dto as any).recipientId ?? currentEntry.recipientId;
        const duplicates = await transaction.get(entryReference.parent
          .where("entryType", "==", "LETTERENTRY")
          .where("recipientId", "==", nextRecipientId)
          .where("title", "==", nextTitle));
        if (duplicates.docs.some((document) => document.id !== entryId)) {
          throw new ConflictException({ code: "DUPLICATE_LETTER_TITLE_RECIPIENT", message: CLIENT_MESSAGES.DUPLICATE_LETTER });
        }
      }
      const activityReference = currentEntry.entryType === "LETTERENTRY"
        ? this.db.collection("users").doc(ownerUid).collection("activity").doc()
        : undefined;
      transaction.create(versionReference, {
        entryId,
        version: currentEntry.currentVersion ?? 1,
        content: currentEntry.finalText ?? currentEntry.originalText,
        previousHash: currentEntry.previousHash,
        entryHash: currentEntry.entryHash,
        createdAt: now,
      });
      transaction.update(entryReference, {
        ...dto,
        writingMode,
        finalText: modeResult.finalText,
        suggestedText: modeResult.suggestedText ?? null,
        currentVersion: nextVersion,
        updatedAt: now,
      });
      if (activityReference) transaction.create(activityReference, {
        activityId: activityReference.id, ownerUid, actorUid: requesterUid, action: "futureMessageUpdated",
        createdAt: now,
        ...(currentEntry.recipientId !== (dto as any).recipientId && (dto as any).recipientId ? { recipientId: (dto as any).recipientId } : {}),
      });
      else writeActivityInTransaction(transaction, ownerUid, requesterUid, {
        action: "diaryEntryUpdated",
        details: { entryId, changedFields: Object.keys(dto).sort() },
      }, now, this.db);

      return {
        entryId,
        currentVersion: nextVersion,
        updatedAt: now,
        finalText: modeResult.finalText,
        suggestedText: modeResult.suggestedText,
      };
    });
  }

  async setFavorite(requesterUid: string, ownerUid: string, entryId: string, isFavorite: boolean) {
    if (requesterUid !== ownerUid) {
      throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_FAVORITE);
    }
    const entryReference = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .doc(entryId);
    await this.db.runTransaction(async (transaction) => {
      const entrySnapshot = await transaction.get(entryReference);
      if (!entrySnapshot.exists) throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_FAVORITE);
      const now = new Date();
      transaction.update(entryReference, { isFavorite, updatedAt: now });
      writeActivityInTransaction(transaction, ownerUid, requesterUid, {
        action: "entryFavoriteChanged", details: { entryId, changedFields: ["isFavorite"] },
      }, now, this.db);
    });
    return { entryId, isFavorite };
  }

  async hideEntry(requesterUid: string, ownerUid: string, entryId: string) {
    if (requesterUid !== ownerUid) {
      throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_HIDE);
    }
    await this.chainIntegrity.assertFirestoreChainValid(ownerUid);

    const entries = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries");
    const entryReference = entries.doc(entryId);
    const ownerReference = this.db.collection("users").doc(ownerUid);
    const tombstoneReference = entries.doc(`hide_${entryId}`);
    const latestChainRecord = entries
      .where("isDraft", "==", false)
      .orderBy("sequence", "desc")
      .limit(1);

    await this.db.runTransaction(async (transaction) => {
      const entrySnapshot = await transaction.get(entryReference);
      const ownerSnapshot = await transaction.get(ownerReference);
      const latestSnapshot = await transaction.get(latestChainRecord);
      const existingTombstone = await transaction.get(tombstoneReference);
      if (!entrySnapshot.exists) throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_HIDE);
      const entry = entrySnapshot.data() as Record<string, any>;
      if (entry.ownerUid !== ownerUid || entry.recordType === "tombstone") {
        throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_HIDE);
      }
      if (entry.isDraft === true) {
        throw new ConflictException(CLIENT_MESSAGES.HIDE_DRAFT_ENTRY);
      }
      if (existingTombstone.exists) {
        const existing = existingTombstone.data() as Record<string, any>;
        if (existing.recordType === "tombstone" && existing.targetEntryId === entryId) {
          return;
        }
        throw new ConflictException(CLIENT_MESSAGES.TOMBSTONE_ID_CONFLICT);
      }

      const now = new Date();
      const latest = latestSnapshot.empty
        ? undefined
        : latestSnapshot.docs[0].data() as Record<string, any>;
      const previousHash = latest?.entryHash ?? ownerSnapshot.data()?.lastHash ?? "GENESIS";
      const sequence = (latest?.sequence ?? ownerSnapshot.data()?.lastSeq ?? 0) + 1;
      const entryHash = calculateHideTombstoneHash({
        previousHash,
        ownerUid,
        entryId: tombstoneReference.id,
        targetEntryId: entryId,
        sequence,
        publishedAt: now,
      });
      transaction.create(tombstoneReference, {
        entryId: tombstoneReference.id,
        ownerUid,
        recordType: "tombstone",
        hashVersion: 2,
        eventType: "hide",
        targetEntryId: entryId,
        sequence,
        previousHash,
        entryHash,
        isDraft: false,
        publishedAt: now,
        createdAt: now,
      });
      transaction.set(ownerReference, {
        lastSeq: sequence,
        lastHash: entryHash,
      }, { merge: true });

      if (entry.entryType === "LETTERENTRY") {
        const activityReference = this.db.collection("users").doc(ownerUid).collection("activity").doc();
        transaction.create(activityReference, { activityId: activityReference.id, ownerUid, actorUid: requesterUid, action: "futureMessageHidden", createdAt: now, entryId });
      } else {
        writeActivityInTransaction(transaction, ownerUid, requesterUid, {
          action: "entryHidden", details: { entryId },
        }, now, this.db);
      }
    });
    const tombstone = await tombstoneReference.get();
    return {
      entryId,
      tombstoneId: tombstone.id,
      sequence: tombstone.data()?.sequence,
      entryHash: tombstone.data()?.entryHash,
      isHidden: true,
    };
  }

  async listVersions(ownerUid: string, entryId: string) {
    const snapshot = await this.db
      .collection("users")
      .doc(ownerUid)
      .collection("versions")
      .doc(entryId)
      .collection("versions")
      .orderBy("version", "desc")
      .get();

    return snapshot.docs.map((document) => ({
      versionId: document.id,
      ...document.data(),
    }));
  }

  async publishDraft(requesterUid: string, ownerUid: string, entryId: string) {
    if (requesterUid !== ownerUid) {
      throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_PUBLISH);
    }
    await this.chainIntegrity.assertFirestoreChainValid(ownerUid);
    const entryReference = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .doc(entryId);
    const ownerReference = this.db.collection("users").doc(ownerUid);
    const publishedEntries = this.db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .where("isDraft", "==", false)
      .orderBy("sequence", "desc")
      .limit(1);

    try {
      return await this.db.runTransaction(async (transaction) => {
        const entrySnapshot = await transaction.get(entryReference);
        const ownerSnapshot = await transaction.get(ownerReference);
        const lastEntriesSnapshot = await transaction.get(publishedEntries);

        if (!entrySnapshot.exists) {
          throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_PUBLISH);
        }

        const entry = entrySnapshot.data() as Record<string, any>;

        if (entry.ownerUid !== ownerUid) {
          throw new ForbiddenException(CLIENT_MESSAGES.OWNER_ONLY_PUBLISH);
        }
        if (entry.isDraft !== true) {
          throw this.alreadyPublishedConflict();
        }

        const lastEntry = lastEntriesSnapshot.empty
          ? undefined
          : lastEntriesSnapshot.docs[0].data() as Record<string, any>;
        const previousHash = lastEntry?.entryHash ?? "GENESIS";
        const sequence = (lastEntry?.sequence ?? ownerSnapshot.data()?.lastSeq ?? 0) + 1;
        const publishedAt = new Date();
        // The chain commits to the owner's original text; processed mode output
        // remains separately stored in finalText and never replaces that input.
        const content = entry.originalText ?? entry.finalText;
        const modeResult = getWritingModeStrategy(
          isWritingMode(entry.writingMode) ? entry.writingMode : "verbatim",
        ).apply(content);
        const entryHash = calculateVersionedEntryHash({
          previousHash,
          ownerUid,
          entryId,
          title: entry.title,
          content,
          suggestedText: modeResult.suggestedText,
          publishedAt,
        });

        transaction.update(entryReference, {
          recordType: "entry",
          hashVersion: 2,
          isDraft: false,
          finalText: modeResult.finalText,
          suggestedText: modeResult.suggestedText ?? null,
          publishedAt,
          sequence,
          previousHash,
          entryHash,
          updatedAt: publishedAt,
        });
        if (entry.entryType === "LETTERENTRY") {
          const activityReference = this.db.collection("users").doc(ownerUid).collection("activity").doc();
          transaction.create(activityReference, {
            activityId: activityReference.id, ownerUid, actorUid: requesterUid,
            action: "futureMessagePublished", createdAt: publishedAt, entryId,
          });
        } else {
          writeActivityInTransaction(transaction, ownerUid, requesterUid, {
            action: "diaryEntryPublished", details: { entryId },
          }, publishedAt, this.db);
        }
        transaction.set(ownerReference, {
          lastSeq: sequence,
          lastHash: entryHash,
        }, { merge: true });

        return { entryId, previousHash, entryHash, sequence, publishedAt };
      });
    } catch (error) {
      // A competing publisher can commit after this transaction's initial reads. If Firestore
      // then rejects the stale transaction, distinguish that race from unrelated failures.
      try {
        const latestEntry = await entryReference.get();
        const latestData = latestEntry.data();
        if (latestEntry.exists && latestData?.ownerUid === ownerUid && latestData.isDraft === false) {
          throw this.alreadyPublishedConflict();
        }
      } catch (verificationError) {
        if (verificationError instanceof ConflictException) throw verificationError;
      }
      throw error;
    }
  }

  private alreadyPublishedConflict(): ConflictException {
    return new ConflictException({
      code: "ENTRY_ALREADY_PUBLISHED",
      message: CLIENT_MESSAGES.ENTRY_ALREADY_PUBLISHED,
    });
  }

  async verifyChain(ownerUid: string) {
    return verifyFirestoreChain(ownerUid);
  }

  async getEntryForViewer(
    requesterUid: string,
    ownerUid: string,
    entryId: string,
    requestedAccess: "existence" | "summary" | "full",
  ) {
    await this.chainIntegrity.assertFirestoreChainValid(ownerUid);
    const entry = await this.getEntry(ownerUid, entryId);

    if (!entry) {
      throw new AccessDenied("Entry not available.");
    }

    if (requesterUid !== ownerUid) {
      const hiddenIds = await getHiddenEntryIds(ownerUid);
      if (entry.isHidden || hiddenIds.has(entryId)) {
        throw new AccessDenied("Entry not available.");
      }
    }

    const isLetterEntry = entry.entryType === "LETTERENTRY";
    if (isLetterEntry && requesterUid !== ownerUid &&
      (entry.recipientId !== requesterUid || entry.isDraft === true || entry.isHidden === true)) {
      throw new AccessDenied("Entry not available.");
    }

    let legacyGrant = { active: true, released: false };
    if (requesterUid !== ownerUid) {
      const service = this.legacyService as LegacyService & {
        getLegacyGrantState?: (requesterUid: string, ownerUid: string) => Promise<{ active: boolean; released?: boolean }>;
      };
      legacyGrant = service.getLegacyGrantState
        ? await service.getLegacyGrantState(requesterUid, ownerUid) as { active: boolean; released: boolean }
        : { active: (await this.legacyService.getActiveLegacyGrant(requesterUid, ownerUid)).active, released: false };
      if (!legacyGrant.active) {
        throw new AccessDenied("Entry not available.");
      }
    }

    const releaseReached = isLetterEntry
      ? isLetterReleaseDateReached(entry.releaseDate, undefined, this.clock)
      : isReleaseDateReached(entry.releaseDate);
    if (requesterUid !== ownerUid && !releaseReached) {
      throw new AccessDenied("Entry is not available yet.");
    }

    const decision = requesterUid === ownerUid
      ? { allowed: true, reason: "Owner access granted." }
      : await this.policyEvaluation.evaluateAccess({
          requesterUid,
          ownerUid,
          entryId,
          requestedAccess,
          releaseDate: entry.releaseDate,
          ...(isLetterEntry ? { entryType: "LETTERENTRY" as const } : {}),
          entry: {
            entryId,
            title: entry.title,
            people: entry.people,
            tags: entry.tags,
          },
          allowFrozenPolicy: legacyGrant.released === true,
        });

    if (!decision.allowed) {
      throw new AccessDenied(decision.reason);
    }

    if (requestedAccess === "existence") {
      return {
        accessGranted: true,
        exists: true,
      };
    }

    if (requestedAccess === "summary") {
      return {
        accessGranted: true,
        summary: entry.summary,
      };
    }

    return {
      accessGranted: true,
      title: entry.title,
      content: entry.finalText ?? entry.originalText,
      createdAt: entry.createdAt,
    };
  }
}


function serializeTimestamp(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    return (value.toDate() as Date).toISOString();
  }
  return typeof value === "string" ? value : null;
}

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
