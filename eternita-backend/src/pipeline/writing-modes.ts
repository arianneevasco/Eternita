import { WRITING_MODES, type WritingMode } from "../policy/ast";
import { correctText } from "./correctText";
import { normalizeText } from "./normalizeText";

export interface WritingModeResult {
  mode: WritingMode;
  originalText: string;
  finalText: string;
  /** Review-only suggestion. It is intentionally not persisted or returned by the API yet. */
  suggestedText?: string;
}

export interface WritingModeStrategy {
  readonly mode: WritingMode;
  apply(originalText: string): WritingModeResult;
}

export class VerbatimWritingMode implements WritingModeStrategy {
  readonly mode = "verbatim" as const;

  apply(originalText: string): WritingModeResult {
    return { mode: this.mode, originalText, finalText: originalText };
  }
}

export class LightFixWritingMode implements WritingModeStrategy {
  readonly mode = "lightfix" as const;

  apply(originalText: string): WritingModeResult {
    const finalText = correctText(normalizeText(originalText));
    return { mode: this.mode, originalText, finalText };
  }
}

export class ReviewWritingMode implements WritingModeStrategy {
  readonly mode = "review" as const;

  apply(originalText: string): WritingModeResult {
    const suggestedText = correctText(normalizeText(originalText));
    return {
      mode: this.mode,
      originalText,
      finalText: originalText,
      suggestedText,
    };
  }
}

export type WritingModeRegistry = ReadonlyMap<WritingMode, WritingModeStrategy>;

export function createWritingModeRegistry(): WritingModeRegistry {
  return new Map<WritingMode, WritingModeStrategy>([
    ["verbatim", new VerbatimWritingMode()],
    ["lightfix", new LightFixWritingMode()],
    ["review", new ReviewWritingMode()],
  ]);
}

export const writingModeRegistry = createWritingModeRegistry();

export function getWritingModeStrategy(
  mode: WritingMode,
  registry: WritingModeRegistry = writingModeRegistry,
): WritingModeStrategy {
  const strategy = registry.get(mode);
  if (!strategy) {
    throw new RangeError(`Unsupported writing mode "${String(mode)}".`);
  }
  return strategy;
}

export function isWritingMode(value: unknown): value is WritingMode {
  return typeof value === "string" && WRITING_MODES.some((mode) => mode === value);
}

/** Resolve a request override or policy default; missing/broken policy falls back to verbatim. */
export async function resolveWritingMode(
  requestedMode: WritingMode | undefined,
  loadPolicyDefault: () => Promise<unknown>,
): Promise<WritingMode> {
  if (requestedMode !== undefined) return requestedMode;

  try {
    const policyDefault = await loadPolicyDefault();
    return isWritingMode(policyDefault) ? policyDefault : "verbatim";
  } catch {
    return "verbatim";
  }
}
