import { describe, expect, it } from "@jest/globals";
import { isLetterReleaseDateReached } from "../src/diary/letter-release-date";

describe("Manila letter release dates", () => {
  it("uses the later of the item and policy date", () => {
    expect(isLetterReleaseDateReached("2040-05-01", "2040-05-02", () => new Date("2040-05-01T15:59:59.999Z"))).toBe(false);
    expect(isLetterReleaseDateReached("2040-05-01", "2040-05-02", () => new Date("2040-05-02T16:00:00.000Z"))).toBe(true);
  });

  it("releases exactly at Manila midnight and not one millisecond before", () => {
    const releaseInstant = Date.parse("2040-05-01T16:00:00.000Z");
    expect(isLetterReleaseDateReached("2040-05-02", undefined, () => new Date(releaseInstant - 1))).toBe(false);
    expect(isLetterReleaseDateReached("2040-05-02", undefined, () => new Date(releaseInstant))).toBe(true);
    expect(isLetterReleaseDateReached("2040-05-02", undefined, () => new Date(releaseInstant + 1))).toBe(true);
  });

  it("treats a missing or invalid item date as never released", () => {
    const future = () => new Date("2999-01-01T00:00:00.000Z");
    expect(isLetterReleaseDateReached(undefined, "2000-01-01", future)).toBe(false);
    expect(isLetterReleaseDateReached("2040-02-30", undefined, future)).toBe(false);
  });

  it("rejects a malformed policy date rather than ignoring the second gate", () => {
    expect(isLetterReleaseDateReached("2000-01-01", "2040-2-01", () => new Date("2999-01-01T00:00:00.000Z"))).toBe(false);
  });
});
