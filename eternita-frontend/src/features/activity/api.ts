import { apiRequest } from "../../api/client";

export interface ActivityItem {
  activityId: string;
  action: string;
  actorUid?: string;
  createdAt: string | null;
  details: Record<string, unknown>;
}

interface ActivityPage {
  items: ActivityItem[];
  nextCursor: string | null;
}

export async function listAllActivityByAction(
  idToken: string,
  action: string,
): Promise<ActivityItem[]> {
  const items: ActivityItem[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;

  do {
    const query = new URLSearchParams({ action, limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page = await apiRequest<ActivityPage>(`/activity?${query}`, { idToken });
    items.push(...page.items);

    if (!page.nextCursor) break;
    if (cursors.has(page.nextCursor)) {
      throw new Error("The activity service returned a repeated pagination cursor.");
    }
    cursors.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (cursor);

  return items;
}
