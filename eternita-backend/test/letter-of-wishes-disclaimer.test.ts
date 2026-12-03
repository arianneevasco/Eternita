import { describe, expect, it } from "@jest/globals";
import { LETTER_OF_WISHES_DISCLAIMER_V1, LETTER_OF_WISHES_DISCLAIMER_VERSION } from "../src/config/disclaimer.constants";
import { publishLetterOfWishesSchema } from "../src/legacy/legacy-item.dto";

describe("Letter of Wishes disclaimer", () => {
  it("has nonempty fixed legal copy and v1 version", () => {
    expect(LETTER_OF_WISHES_DISCLAIMER_V1.trim().length).toBeGreaterThan(0);
    expect(LETTER_OF_WISHES_DISCLAIMER_VERSION).toBe("v1");
    expect(LETTER_OF_WISHES_DISCLAIMER_V1).toContain("It is not a will and does not\nreplace one.");
  });

  it("rejects publishing without acknowledgement or with another version", () => {
    expect(publishLetterOfWishesSchema.safeParse({}).success).toBe(false);
    expect(publishLetterOfWishesSchema.safeParse({ acknowledged: false, disclaimerVersion: "v1" }).success).toBe(false);
    expect(publishLetterOfWishesSchema.safeParse({ acknowledged: true, disclaimerVersion: "v2" }).success).toBe(false);
  });
});
