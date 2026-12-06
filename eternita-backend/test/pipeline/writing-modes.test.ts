import { describe, expect, test, jest } from "@jest/globals";
import { WRITING_MODES, type WritingMode } from "../../src/policy/ast";
import { createEntrySchema } from "../../src/diary/dto";
import { createEntry, processEntry } from "../../src/pipeline/processEntry";
import {
  getWritingModeStrategy,
  resolveWritingMode,
  writingModeRegistry,
  type WritingModeStrategy,
} from "../../src/pipeline/writing-modes";

const originalText = "  maria   visited  baguio .  ";

describe("writing mode strategies", () => {
  test("Verbatim preserves exact original text as final text", () => {
    const entry = createEntry("entry-verbatim", originalText);
    const processed = processEntry(entry, "verbatim");

    expect(processed.originalText).toBe(originalText);
    expect(processed.finalText).toBe(originalText);
    expect(entry.originalText).toBe(originalText);
  });

  test("Light Fix applies deterministic correctText and preserves original", () => {
    const entry = createEntry("entry-lightfix", originalText);
    const processed = processEntry(entry, "lightfix");

    expect(processed.originalText).toBe(originalText);
    expect(processed.finalText).toBe("Maria visited baguio.");
    expect(entry.originalText).toBe(originalText);
  });

  test("Review returns a suggestion without changing finalText", () => {
    const entry = createEntry("entry-review", originalText);
    const processed = processEntry(entry, "review");

    expect(processed.originalText).toBe(originalText);
    expect(processed.finalText).toBe(originalText);
    expect(processed.suggestedText).toBe("Maria visited baguio.");
    expect(entry.originalText).toBe(originalText);
  });

  test("every WritingMode value has a registered strategy", () => {
    for (const mode of WRITING_MODES) {
      expect(writingModeRegistry.has(mode)).toBe(true);
      expect(getWritingModeStrategy(mode).mode).toBe(mode);
    }
  });

  test("selection delegates to registry lookup rather than mode-name branches", () => {
    const strategy: WritingModeStrategy = {
      mode: "verbatim",
      apply: (text) => ({ mode: "verbatim", originalText: text, finalText: text }),
    };
    const registry = new Map<WritingMode, WritingModeStrategy>([["verbatim", strategy]]);

    expect(getWritingModeStrategy("verbatim", registry)).toBe(strategy);
  });

  test("unregistered mode values are rejected", () => {
    expect(() => getWritingModeStrategy("unknown" as WritingMode)).toThrow(
      'Unsupported writing mode "unknown".',
    );
  });

  test("request mode overrides the policy default", async () => {
    const loadPolicyDefault = jest.fn(async () => "review");

    await expect(resolveWritingMode("lightfix", loadPolicyDefault)).resolves.toBe("lightfix");
    expect(loadPolicyDefault).not.toHaveBeenCalled();
  });

  test("uses the owner's policy default when request mode is omitted", async () => {
    await expect(resolveWritingMode(undefined, async () => "review")).resolves.toBe("review");
  });

  test("falls back to Verbatim when there is no policy or policy lookup fails", async () => {
    await expect(resolveWritingMode(undefined, async () => undefined)).resolves.toBe("verbatim");
    await expect(resolveWritingMode(undefined, async () => { throw new Error("lookup failed"); }))
      .resolves.toBe("verbatim");
  });

  test("DTO rejects unknown request mode values", () => {
    const parsed = createEntrySchema.safeParse({
      title: "Test",
      originalText,
      journal: "Personal",
      entryDate: "2026-12-05",
      entryTime: "12:00",
      mood: 3,
      writingMode: "automatic",
    });

    expect(parsed.success).toBe(false);
  });
});
