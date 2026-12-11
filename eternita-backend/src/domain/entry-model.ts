import { DiaryEntry } from "../models/DiaryEntry";
import { Entry } from "../models/Entry";
import { LetterOfWishes } from "../models/LetterOfWishes";

export interface DiaryModelInput {
  entryId: string;
  entryDate: string;
  originalText: string;
  tags?: string[];
  mood?: number;
  entryType?: string;
  releaseDate?: string | null;
  recipientId?: string;
}

export function createDiaryModelEntry(input: DiaryModelInput): Entry {
  if (
    (input.entryType === "LETTERENTRY" || input.entryType === "LETTEROFWISHES") &&
    typeof input.releaseDate === "string" &&
    typeof input.recipientId === "string"
  ) {
    return new LetterOfWishes(
      input.entryId,
      input.entryDate,
      input.originalText,
      input.releaseDate,
      input.recipientId,
      input.tags ?? [],
    );
  }

  return new DiaryEntry(
    input.entryId,
    input.entryDate,
    input.originalText,
    input.tags ?? [],
    input.mood ?? 3,
  );
}
