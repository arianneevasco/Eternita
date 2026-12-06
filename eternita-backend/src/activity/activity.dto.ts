import { z } from "zod";

export const activityQuerySchema = z.object({
  limit: z.string().optional().transform((value) => value === undefined ? 20 : Number(value)).pipe(z.number().int().min(1).max(100)),
  cursor: z.string().trim().min(1).max(512).optional(),
  action: z.string().trim().min(1).max(100).optional(),
}).strict();

export type ActivityQueryDto = z.infer<typeof activityQuerySchema>;
