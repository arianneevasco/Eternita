import { z } from "zod";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidDateOnly, CLIENT_MESSAGES.INVALID_CALENDAR_DATE);

export const weeklySummarySchema = z.object({
  ownerUid: z.string().trim().min(1).max(128).optional(),
  weekOf: dateOnly,
}).strict();
export type WeeklySummaryDto = z.infer<typeof weeklySummarySchema>;

export const monthlySummarySchema = z.object({
  ownerUid: z.string().trim().min(1).max(128).optional(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
}).strict();
export type MonthlySummaryDto = z.infer<typeof monthlySummarySchema>;

export const lifeStorySummarySchema = z.object({
  ownerUid: z.string().trim().min(1).max(128).optional(),
}).strict();
export type LifeStorySummaryDto = z.infer<typeof lifeStorySummarySchema>;

function isValidDateOnly(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
