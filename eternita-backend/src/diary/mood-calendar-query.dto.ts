import { z } from "zod";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Expected a valid calendar date in YYYY-MM-DD format");

export const moodCalendarQuerySchema = z.object({
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  journal: z.string().trim().min(1).max(100).optional(),
}).strict().superRefine((query, context) => {
  if (query.startDate && query.endDate && query.startDate > query.endDate) {
    context.addIssue({ code: "custom", path: ["endDate"], message: "endDate must be on or after startDate" });
  }
});

export type MoodCalendarQueryDto = z.infer<typeof moodCalendarQuerySchema>;
