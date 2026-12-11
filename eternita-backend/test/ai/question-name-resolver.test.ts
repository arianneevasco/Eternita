import { describe, expect, it } from "@jest/globals";
import { AmbiguousName } from "../../src/common/ambiguous-name";
import { assertQuestionNamesUnambiguous } from "../../src/ai/question-name-resolver";

describe("question name resolution", () => {
  const people = [
    { uid: "person-1", name: "Maria Santos", handle: "maria_santos" },
    { uid: "person-2", name: "Maria Chen", handle: "maria_chen" },
    { uid: "person-3", name: "John Smith", handle: "john_smith" },
  ];

  it("raises AmbiguousName when a shared first name appears in the question", () => {
    expect(() => assertQuestionNamesUnambiguous("What did Maria write?", people))
      .toThrow(AmbiguousName);
  });

  it("accepts a uniquely identifying full name despite a shared first name", () => {
    expect(() => assertQuestionNamesUnambiguous("What did Maria Santos write?", people))
      .not.toThrow();
  });

  it("accepts a unique first name and ignores unrelated question words", () => {
    expect(() => assertQuestionNamesUnambiguous("What did John write about family?", people))
      .not.toThrow();
    expect(() => assertQuestionNamesUnambiguous("What was written about family?", people))
      .not.toThrow();
  });
});
