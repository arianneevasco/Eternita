import { normalizeText } from "./normalizeText";
import { extractNames } from "./extractNames";
import { extractTopics } from "./extractTopics";
import { createTextDiff } from "./createTextDiff";
import type { DiaryEntry, ProcessedEntry } from "./types";
import type { WritingMode } from "../policy/ast";
import { getWritingModeStrategy } from "./writing-modes";

export function createEntry(id: string, originalText: string): DiaryEntry {
  return Object.freeze({
    id,
    originalText,
  });
}

export function processEntry(
  entry: DiaryEntry,
  mode: WritingMode = "verbatim",
): ProcessedEntry {
  if (!entry || typeof entry.originalText !== "string") {
    throw new TypeError("Entry must contain originalText as a string.");
  }

  const normalizedText = normalizeText(entry.originalText);
  const result = getWritingModeStrategy(mode).apply(entry.originalText);
  const correctedText = result.suggestedText ?? result.finalText;

  return Object.freeze({
    id: entry.id,
    writingMode: result.mode,
    originalText: entry.originalText,
    normalizedText,
    names: extractNames(normalizedText),
    topics: extractTopics(normalizedText),
    correctedText,
    finalText: result.finalText,
    ...(result.suggestedText === undefined ? {} : { suggestedText: result.suggestedText }),
    diff: createTextDiff(entry.originalText, correctedText),
  });
}
