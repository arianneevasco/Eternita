import { describe, expect, it } from "@jest/globals";
import { removePersonAccessRules } from "../../src/policy/person-access-policy";

describe("removePersonAccessRules", () => {
  it("removes one protocol and preserves other people's rules", () => {
    const policy = [
      "protocol juan:",
      "  may read summary of entries tagged family",
      "",
      "protocol maria:",
      "  may see existence of entries tagged work",
    ].join("\n");

    expect(removePersonAccessRules(policy, "juan"))
      .toBe("protocol maria:\n  may see existence of entries tagged work");
  });

  it("returns no policy when removing its only person", () => {
    expect(removePersonAccessRules(
      "protocol juan:\n  may read summary of entries tagged family",
      "juan",
    )).toBeUndefined();
  });

  it("leaves a policy unchanged when the person has no protocol", () => {
    const policy = "protocol maria:\n  may read summary of entries tagged family";
    expect(removePersonAccessRules(policy, "juan")).toBe(policy);
  });
});
