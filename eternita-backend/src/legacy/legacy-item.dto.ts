import { z } from "zod";

const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}, "Invalid calendar date.").optional();

export const createLetterOfWishesSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().min(1).max(20000),
  releaseDate: dateOnlySchema,
  recipientIds: z.array(z.string().min(1).max(128)).min(1).max(50),
  people: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)).default([]),
  tags: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)).default([]),
});
export type CreateLetterOfWishesDto = z.infer<typeof createLetterOfWishesSchema>;

export const editLetterOfWishesSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().min(1).max(20000).optional(),
  releaseDate: dateOnlySchema,
  recipientIds: z.array(z.string().min(1).max(128)).min(1).max(50).optional(),
  people: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)).optional(),
  tags: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: "At least one field must be supplied." });
export type EditLetterOfWishesDto = z.infer<typeof editLetterOfWishesSchema>;

export const publishLetterOfWishesSchema = z.object({
  acknowledged: z.literal(true),
  disclaimerVersion: z.literal("v1"),
});
export type PublishLetterOfWishesDto = z.infer<typeof publishLetterOfWishesSchema>;
