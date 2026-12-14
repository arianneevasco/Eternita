import { describe, expect, it } from "@jest/globals";
import { LETTER_OF_WISHES_DISCLAIMER_V1, LETTER_OF_WISHES_DISCLAIMER_VERSION } from "../src/config/disclaimer.constants";
import { createFinalWishesSchema, publishLetterOfWishesSchema } from "../src/legacy/legacy-item.dto";

describe("Letter of Wishes disclaimer", () => {
  it("has nonempty fixed legal copy and v1 version", () => {
    expect(LETTER_OF_WISHES_DISCLAIMER_V1.trim().length).toBeGreaterThan(0);
    expect(LETTER_OF_WISHES_DISCLAIMER_VERSION).toBe("v1");
    expect(LETTER_OF_WISHES_DISCLAIMER_V1).toBe(`Your Letter of Wishes is a personal message. It is not a will and does not
replace one. It does not legally distribute your property.

Under Philippine law, a valid will must follow formal requirements. A
holographic will must be entirely written, dated, and signed by your own hand.
Any other will must be signed by you, attested and subscribed by at least three
credible witnesses, and acknowledged before a notary public.

Eternita does not provide legal advice. If you want your wishes about your
property to be legally binding, please consult a lawyer.`);
  });

  it("rejects publishing without acknowledgement or with another version", () => {
    expect(publishLetterOfWishesSchema.safeParse({}).success).toBe(false);
    expect(publishLetterOfWishesSchema.safeParse({ acknowledged: false, disclaimerVersion: "v1" }).success).toBe(false);
    expect(publishLetterOfWishesSchema.safeParse({ acknowledged: true, disclaimerVersion: "v2" }).success).toBe(false);
  });

  it("validates Final Wishes without a scheduled release date", () => {
    const parsed = createFinalWishesSchema.safeParse({
      title: "For later",
      content: "A message",
      recipientIds: ["recipient-uid"],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).not.toHaveProperty("releaseDate");
  });
});
