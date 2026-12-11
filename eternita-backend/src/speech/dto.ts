import { z } from "zod";

export const ALLOWED_AUDIO_TYPES = [
  "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp3",
  "audio/wav", "audio/mp4", "audio/x-m4a",
];
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export const transcriptResultSchema = z.object({
  transcript: z.string().trim().min(1),
  language: z.string().trim().min(1),
}).strict();

export type TranscriptResult = z.infer<typeof transcriptResultSchema>;
