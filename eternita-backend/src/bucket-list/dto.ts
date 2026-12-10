import { z } from "zod";

export const createBucketItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(2_000).optional(),
}).strict();

export const updateBucketItemSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  notes: z.string().max(2_000).optional(),
  status: z.enum(["open", "done"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const listBucketItemsQuerySchema = z.object({
  status: z.enum(["open", "done"]).optional(),
}).strict();

export type CreateBucketItemDto = z.infer<typeof createBucketItemSchema>;
export type UpdateBucketItemDto = z.infer<typeof updateBucketItemSchema>;
export type ListBucketItemsQueryDto = z.infer<typeof listBucketItemsQuerySchema>;
export type BucketItemStatus = "open" | "done";

export interface BucketItem {
  id: string;
  ownerId: string;
  title: string;
  notes?: string;
  status: BucketItemStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
