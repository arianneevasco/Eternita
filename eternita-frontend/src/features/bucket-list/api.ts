import { apiRequest } from "../../api/client";

export type BucketItemStatus = "open" | "done";

export interface BucketListItem {
  id: string;
  ownerId: string;
  title: string;
  notes?: string;
  status: BucketItemStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface CreateBucketListItemInput {
  title: string;
  notes?: string;
}

export interface SharedBucketList {
  accessGranted: boolean;
  items: BucketListItem[];
}

export function listBucketListItems(
  idToken: string,
  status?: BucketItemStatus,
): Promise<BucketListItem[]> {
  const query = status ? `?${new URLSearchParams({ status }).toString()}` : "";
  return apiRequest<BucketListItem[]>(`/bucket-list${query}`, { idToken });
}

export function listSharedBucketListItems(idToken: string, ownerUid: string): Promise<SharedBucketList> {
  return apiRequest<SharedBucketList>(`/bucket-list/shared/${encodeURIComponent(ownerUid)}`, { idToken });
}

export function createBucketListItem(
  idToken: string,
  input: CreateBucketListItemInput,
): Promise<BucketListItem> {
  return apiRequest<BucketListItem>("/bucket-list", {
    method: "POST",
    idToken,
    body: input,
  });
}

export function updateBucketListItem(
  idToken: string,
  id: string,
  update: { title?: string; notes?: string; status?: BucketItemStatus },
): Promise<BucketListItem> {
  return apiRequest<BucketListItem>(`/bucket-list/${encodeURIComponent(id)}`, {
    method: "PATCH",
    idToken,
    body: update,
  });
}

export function deleteBucketListItem(
  idToken: string,
  id: string,
): Promise<{ id: string; deleted: true }> {
  return apiRequest<{ id: string; deleted: true }>(`/bucket-list/${encodeURIComponent(id)}`, {
    method: "DELETE",
    idToken,
  });
}
