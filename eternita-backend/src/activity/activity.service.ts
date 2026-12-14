import { BadRequestException, Injectable } from "@nestjs/common";
import { getDb } from "../config/firebase";
import { ActivityQueryDto } from "./activity.dto";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

/** Fields that may be persisted for each activity kind. Keep this metadata-only. */
export interface ActivityDetailsByAction {
  registerOwner: { ownerUid?: string };
  futureMessageCreated: { entryId?: string; recipientId?: string };
  futureMessageUpdated: { entryId?: string; recipientId?: string };
  futureMessageHidden: { entryId?: string };
  futureMessagePublished: { entryId?: string };
  letterOfWishesCreated: { itemId?: string; recipientIds?: string[] };
  letterOfWishesRecipientLinked: { itemId?: string; recipientId?: string };
  letterOfWishesRecipientUnlinked: { itemId?: string; recipientId?: string };
  letterOfWishesUpdated: { itemId?: string; recipientIds?: string[] };
  letterOfWishesPublished: { itemId?: string; recipientIds?: string[]; disclaimerVersion?: string };
  letterOfWishesHidden: { itemId?: string };
  deathReportSubmitted: { reportId?: string };
  deathReportConfirmed: { reportId?: string };
  policiesFrozen: { reportId?: string; policyIds?: string[]; policyId?: string };
  policyFrozen: { policyId?: string; status?: string };
  legacyGrantReleased: { reportId?: string; requestId?: string; requesterUid?: string };
  legacyAccessRequested: { requestId?: string; requesterUid?: string; status?: string };
  legacyRequestApproved: { requestId?: string; requesterUid?: string; status?: string };
  legacyRequestDenied: { requestId?: string; requesterUid?: string; status?: string };
  legacyRequestActivated: { requestId?: string; requesterUid?: string; status?: string };
  legacyGrantPreauthorized: { requestId?: string; requesterUid?: string; status?: string };
  legacyRequestRevoked: { requestId?: string; requesterUid?: string; status?: string };
  legacyRequestCancelled: { requestId?: string; requesterUid?: string; status?: string };
  policyCreated: { policyId?: string; version?: number; status?: string; supersededPolicyIds?: string[] };
  profileUpdated: { changedFields?: string[] };
  securitySettingsChanged: { changedFields?: string[] };
  inviteCreated: { inviteId?: string; role?: string };
  recipientJoined: { inviteId?: string; recipientUid?: string; role?: string };
  recipientUnregistered: { recipientUid?: string };
  roleAssigned: { inviteId?: string; recipientUid?: string; role?: string };
  deathReporterChanged: { requesterUid?: string; canReportDeath?: boolean };
  bucketListAccessChanged: { recipientUid?: string; canViewBucketList?: boolean };
  sessionStarted: { sessionIdHash?: string };
  diaryEntryCreated: { entryId?: string };
  diaryEntryUpdated: { entryId?: string; changedFields?: string[] };
  diaryEntryPublished: { entryId?: string };
  entryFavoriteChanged: { entryId?: string; changedFields?: string[] };
  entryHidden: { entryId?: string };
}

export type ActivityAction = keyof ActivityDetailsByAction;
export type ActivityEvent<A extends ActivityAction = ActivityAction> = {
  action: A;
  details: ActivityDetailsByAction[A];
};

const ACTIVITY_DETAIL_ALLOWLIST: Record<ActivityAction, readonly string[]> = {
  registerOwner: ["ownerUid"],
  futureMessageCreated: ["entryId", "recipientId"], futureMessageUpdated: ["entryId", "recipientId"],
  futureMessageHidden: ["entryId"], futureMessagePublished: ["entryId"],
  letterOfWishesCreated: ["itemId", "recipientIds"], letterOfWishesRecipientLinked: ["itemId", "recipientId"],
  letterOfWishesRecipientUnlinked: ["itemId", "recipientId"], letterOfWishesUpdated: ["itemId", "recipientIds"],
  letterOfWishesPublished: ["itemId", "recipientIds", "disclaimerVersion"], letterOfWishesHidden: ["itemId"],
  deathReportSubmitted: ["reportId"], deathReportConfirmed: ["reportId"],
  policiesFrozen: ["reportId", "policyIds", "policyId"], legacyGrantReleased: ["reportId", "requestId", "requesterUid"],
  policyFrozen: ["policyId", "status"],
  legacyAccessRequested: ["requestId", "requesterUid", "status"], legacyRequestApproved: ["requestId", "requesterUid", "status"],
  legacyRequestDenied: ["requestId", "requesterUid", "status"], legacyRequestActivated: ["requestId", "requesterUid", "status"],
  legacyGrantPreauthorized: ["requestId", "requesterUid", "status"],
  legacyRequestRevoked: ["requestId", "requesterUid", "status"], legacyRequestCancelled: ["requestId", "requesterUid", "status"],
  policyCreated: ["policyId", "version", "status", "supersededPolicyIds"], profileUpdated: ["changedFields"],
  securitySettingsChanged: ["changedFields"], inviteCreated: ["inviteId", "role"],
  recipientJoined: ["inviteId", "recipientUid", "role"], recipientUnregistered: ["recipientUid"],
  roleAssigned: ["inviteId", "recipientUid", "role"],
  deathReporterChanged: ["requesterUid", "canReportDeath"],
  bucketListAccessChanged: ["recipientUid", "canViewBucketList"],
  sessionStarted: ["sessionIdHash"], diaryEntryCreated: ["entryId"], diaryEntryUpdated: ["entryId", "changedFields"],
  diaryEntryPublished: ["entryId"], entryFavoriteChanged: ["entryId", "changedFields"], entryHidden: ["entryId"],
};

function safeDetails(action: string, details: Record<string, unknown>): Record<string, unknown> {
  const allowed = ACTIVITY_DETAIL_ALLOWLIST[action as ActivityAction] ?? [];
  return Object.fromEntries(Object.entries(details).filter(([key, value]) =>
    allowed.includes(key) && (typeof value === "string" || typeof value === "number" ||
      (Array.isArray(value) && value.every((part) => typeof part === "string"))),
  ));
}

/** Writes a metadata-only event in the caller's Firestore transaction. */
export function writeActivityInTransaction<A extends ActivityAction>(
  transaction: FirebaseFirestore.Transaction,
  ownerUid: string,
  actorUid: string,
  event: ActivityEvent<A>,
  createdAt: Date | FirebaseFirestore.Timestamp = new Date(),
  db = getDb(),
): void {
  const reference = db.collection("users").doc(ownerUid).collection("activity").doc();
  transaction.create(reference, {
    activityId: reference.id, ownerUid, actorUid, action: event.action, createdAt,
    details: safeDetails(event.action, event.details as Record<string, unknown>),
  });
}

export interface ActivityItem {
  activityId: string;
  action: string;
  actorUid?: string;
  createdAt: string | null;
  details: Record<string, unknown>;
}

function timestampMillis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    const date = (value.toDate as () => Date)();
    return date instanceof Date && Number.isFinite(date.getTime()) ? date.getTime() : null;
  }
  if (typeof value === "string" || typeof value === "number") {
    const millis = new Date(value).getTime();
    return Number.isFinite(millis) ? millis : null;
  }
  return null;
}

@Injectable()
export class ActivityService {
  async list(ownerUid: string, query: ActivityQueryDto) {
    const snapshot = await getDb().collection("users").doc(ownerUid).collection("activity").get();
    const items = snapshot.docs
      .map((document): { item: ActivityItem; millis: number } | null => {
        const data = document.data();
        const action = typeof data.action === "string" ? data.action : "unknown";
        const millis = timestampMillis(data.createdAt) ?? timestampMillis(data.at);
        // New records use a nested details object. Older records flattened event
        // fields into the document; normalize those, but expose only allowlisted keys.
        const rawDetails = data.details && typeof data.details === "object" && !Array.isArray(data.details)
          ? data.details as Record<string, unknown>
          : Object.fromEntries(Object.entries(data).filter(([key]) =>
            !["activityId", "ownerUid", "actorUid", "action", "createdAt", "at"].includes(key),
          ));
        const details = safeDetails(action, rawDetails);
        return {
          item: {
            activityId: typeof data.activityId === "string" ? data.activityId : document.id,
            action,
            ...(typeof data.actorUid === "string" ? { actorUid: data.actorUid } : {}),
            createdAt: millis === null ? null : new Date(millis).toISOString(),
            details,
          },
          millis: millis ?? 0,
        };
      })
      .filter((row): row is { item: ActivityItem; millis: number } => row !== null)
      .filter(({ item }) => query.action === undefined || item.action === query.action)
      .sort((a, b) => b.millis - a.millis || b.item.activityId.localeCompare(a.item.activityId));

    let startIndex = 0;
    if (query.cursor) {
      const cursorIndex = items.findIndex(({ item }) => item.activityId === query.cursor);
      if (cursorIndex < 0) throw new BadRequestException(CLIENT_MESSAGES.INVALID_ACTIVITY_CURSOR);
      startIndex = cursorIndex + 1;
    }
    const page = items.slice(startIndex, startIndex + query.limit);
    const hasMore = startIndex + page.length < items.length;
    return {
      items: page.map(({ item }) => item),
      nextCursor: hasMore && page.length ? page[page.length - 1].item.activityId : null,
    };
  }
}
