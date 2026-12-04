import { BadRequestException, Injectable } from "@nestjs/common";
import { getDb } from "../config/firebase";
import { ActivityQueryDto } from "./activity.dto";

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
        const excluded = new Set(["activityId", "ownerUid", "actorUid", "action", "createdAt", "at"]);
        const details = Object.fromEntries(Object.entries(data).filter(([key]) => !excluded.has(key)));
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
      if (cursorIndex < 0) throw new BadRequestException("Invalid activity cursor.");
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
