export interface DiaryEntry {
    id: string;
    originalText: string;
}

export type DiffChangeType = "unchanged" | "removed" | "added";

export interface DiffChange {
    type: DiffChangeType;
    value: string;
}

export interface ProcessedEntry {
    id: string;
    writingMode: import("../policy/ast").WritingMode;
    originalText: string;
    normalizedText: string;
    names: readonly string[];
    topics: readonly string[];
    correctedText: string;
    finalText: string;
    suggestedText?: string;
    diff: readonly DiffChange[];
}
