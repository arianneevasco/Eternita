import { z } from "zod";
import { WRITING_MODES } from "../policy/ast";

export const entryContentSchema = z.object({
  title: z.string().min(1).max(200),
  originalText: z.string().min(1).max(20000),
  journal: z.string().min(1).max(100),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entryTime: z.string().regex(/^\d{2}:\d{2}$/),
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mood: z.number().int().min(1).max(5),
  people: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)).default([]),
  tags: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)).default([]),
  isFavorite: z.boolean().default(false),
  isDraft: z.boolean().default(true),
  writingMode: z.enum(WRITING_MODES).optional(),
});

export type EntryContent = z.infer<typeof entryContentSchema>;

export const createEntrySchema = entryContentSchema;
export type CreateEntryDto = z.infer<typeof createEntrySchema>;

export const editEntrySchema = entryContentSchema.partial();
export type EditEntryDto = z.infer<typeof editEntrySchema>;

export const futureMessageSchema = entryContentSchema.extend({
  title: z.string().trim().min(1).max(200),
  recipientId: z.string().min(1).max(128),
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidDateOnly, "Invalid calendar date.").optional(),
}).refine((value) => value.isDraft !== false, { message: "Future messages must be created as drafts." });
export type FutureMessageDto = z.infer<typeof futureMessageSchema>;

export const editFutureMessageSchema = editEntrySchema.extend({
  title: z.string().trim().min(1).max(200).optional(),
  recipientId: z.string().min(1).max(128).optional(),
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidDateOnly, "Invalid calendar date.").optional(),
});
export type EditFutureMessageDto = z.infer<typeof editFutureMessageSchema>;

function isValidDateOnly(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
