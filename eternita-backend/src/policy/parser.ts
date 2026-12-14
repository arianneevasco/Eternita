import {
  Token,
  tokenize,
} from "./lexer";
import { PolicySyntaxError } from "./policy-syntax-error";
import {
  PolicyProgram,
  Protocol,
  PolicyStatement,
  SeeStatement,
  ReleaseStatement,
  CustodyStatement,
  ModeStatement,
  WritingMode,
} from "./ast";

const MODES: WritingMode[] = [
  "verbatim",
  "lightfix",
  "light_fix" as WritingMode,
  "review",
];

export function parsePolicy(
  source: string
): PolicyProgram {
  const tokens = tokenize(source);
  let index = 0;

  const peek = () => tokens[index];
  const advance = () => tokens[index++];
  const isWord = (token: Token) =>
    token.type === "KEYWORD" || token.type === "NAME";

  function fail(
    message: string,
    line = peek().line,
    column = peek().column,
    expected = message
  ): never {
    throw new PolicySyntaxError(
      message,
      line,
      column,
      expected
    );
  }

  function expectWord(value: string) {
    const token = peek();

    if (
      !isWord(token) ||
      token.value !== value
    ) {
      fail(`Expected "${value}"`);
    }

    advance();
  }

  function expectColon() {
    const token = peek();

    if (token.type !== "SYMBOL" || token.value !== ":") {
      fail('Expected ":"');
    }

    advance();
  }

  function name(): string {
    const token = peek();

    if (!isWord(token)) {
      fail("Expected a name", token.line, token.column, "name");
    }

    if (
      !/^[a-z][a-z0-9_]{0,30}$/.test(token.value)
    ) {
      fail("Invalid identifier", token.line, token.column, "lowercase identifier");
    }

    advance();
    return token.value;
  }

  function protocol(): Protocol {
    const line = peek().line;

    expectWord("protocol");
    const owner = name();
    expectColon();

    const statements: PolicyStatement[] = [];

    while (
      peek().type !== "EOF" &&
      !(
        isWord(peek()) &&
        peek().value === "protocol"
      )
    ) {
      statements.push(statement(owner));
    }

    if (statements.length === 0) {
      fail(
        `Protocol "${owner}" has no statements`,
        line,
        peek().column,
        "statement"
      );
    }

    return {
      name: owner,
      statements,
      line,
    };
  }

  function statement(
    owner: string
  ): PolicyStatement {
    if (peek().value === "may") {
      return see();
    }

    if (peek().value === "release") {
      return release(owner);
    }

    if (peek().value === "transfer") {
      return custody();
    }

    if (peek().value === "default") {
      return mode();
    }

    fail("Unsupported policy statement", peek().line, peek().column, "permission, letter release, custody transfer, or default writing mode");
  }

  function see(): SeeStatement {
    const line = peek().line;

    expectWord("may");

    let allow = true;

    if (peek().value === "not") {
      allow = false;
      advance();
    }

    const action = peek().value;

    if (action !== "see" && action !== "read") {
      fail("Unsupported access verb", peek().line, peek().column, '"see" or "read"');
    }

    advance();

    const kind = peek().value;

    if (
      kind !== "existence" &&
      kind !== "summary" &&
      kind !== "full"
    ) {
      fail("Unsupported information type", peek().line, peek().column, '"existence" or "summary" (or "full" as currently accepted)');
    }

    advance();

    expectWord("of");
    expectWord("entries");

    const by = peek().value;

    if (
      by !== "mentioning" &&
      by !== "tagged"
    ) {
      fail("Unsupported topic condition", peek().line, peek().column, '"mentioning" or "tagged"');
    }

    advance();

    const valueToken = peek();
    if (!isWord(valueToken) && valueToken.type !== "STRING") {
      fail("Expected a name or quoted topic", valueToken.line, valueToken.column, "name or string");
    }
    const value = valueToken.value;
    advance();

    return {
      type: "see",
      allow,
      kind: kind as "existence" | "summary" | "full",
      by:
        by === "mentioning"
          ? "mentions"
          : "tag",
      value,
      line,
    };
  }

  function release(
    owner: string
  ): ReleaseStatement {
    const line = peek().line;

    expectWord("release");
    expectWord("letter");

    const titleParts: string[] = [];

    while (
      peek().type !== "EOF" &&
      !(
        isWord(peek()) &&
        peek().value === "to" &&
        isWord(tokens[index + 1]) &&
        isWord(tokens[index + 2]) &&
        tokens[index + 2]?.value === "when"
      )
    ) {
      titleParts.push(advance().value);
    }

    if (titleParts.length === 0) {
      fail("Letter title must not be empty", peek().line, peek().column, "title word");
    }

    const title = titleParts.join(" ");

    expectWord("to");
    const recipient = name();

    if (recipient !== owner) {
      fail(
        "Letter recipient must match the surrounding protocol",
        line,
        peek().column,
        `recipient "${owner}"`
      );
    }

    expectWord("when");
    expectWord("date");

    let comparison: ">=" | "on" = "on";
    if (peek().type === "SYMBOL" && peek().value === ">=") {
      comparison = ">=";
      advance();
    }
    const dateToken = peek();

    if (dateToken.type !== "DATE") {
      fail("Expected a date", dateToken.line, dateToken.column, "YYYY-MM-DD date");
    }

    advance();
    return {
      type: "release",
      title,
      to: recipient,
      on: dateToken.value,
      comparison,
      line,
    };
  }

  function custody(): CustodyStatement {
    const line = peek().line;

    expectWord("transfer");
    expectWord("custody");
    expectWord("to");
    const recipient = name();
    let condition: CustodyStatement["condition"];
    if (peek().value === "if") {
      advance(); expectWord("trustee"); expectWord("unavailable"); expectWord("for");
      const duration = peek();
      if (duration.type !== "NUMBER" || !/^\d+$/.test(duration.value)) {
        fail("Expected a duration in days", duration.line, duration.column, "number of days");
      }
      advance(); expectWord("days");
      condition = { kind: "trustee-unavailable", days: Number(duration.value) };
    }
    return {
      type: "custody",
      to: recipient,
      ...(condition ? { condition } : {}),
      line,
    };
  }

  function mode(): ModeStatement {
    const line = peek().line;

    expectWord("default");
    expectWord("writing");
    expectWord("mode");
    if (peek().type === "SYMBOL" && peek().value === ":") advance();

    const token = peek();

    if (
      !MODES.includes(
        token.value as WritingMode
      )
    ) {
      fail("Unsupported writing mode", token.line, token.column, '"verbatim", "lightfix", or "review"');
    }

    advance();

    return {
      type: "mode",
      mode: (token.value === "light_fix" ? "lightfix" : token.value) as WritingMode,
      line,
    };
  }

  const protocols: Protocol[] = [];
  const names = new Set<string>();

  while (peek().type !== "EOF") {
    const protocolNode = protocol();

    if (names.has(protocolNode.name)) {
      fail(
        `Duplicate protocol for "${protocolNode.name}"`,
        protocolNode.line,
        peek().column,
        "unique protocol name"
      );
    }

    names.add(protocolNode.name);
    protocols.push(protocolNode);
  }

  if (protocols.length === 0) {
    fail("Policy is empty", 1);
  }

  return { protocols };
}
