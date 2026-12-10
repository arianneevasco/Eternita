import { parsePolicy } from '../src/policy/parser';
import { PolicySyntaxError } from '../src/policy/policy-syntax-error';
import { describe, expect, it } from '@jest/globals';

const sample1 = `
protocol maria:
    may see existence of entries mentioning maria
    may read summary of entries tagged family
    may not read summary of entries tagged health
`;

const sample2 = `
protocol maria:
    release letter To my daughter to maria when date 2040-05-01

protocol juan:
    transfer custody to juan
`;

const sample3 = `
protocol maria:
    may read summary of entries tagged family
    may not read summary of entries tagged health

protocol juan:
    default writing mode lightfix
`;

const handoutPolicy = `
protocol maria:
    may see existence of entries mentioning maria
    may read summary of entries tagged family
    may not read summary of entries tagged health
    release letter To my daughter to maria when date 2040-05-01
    transfer custody to juan
    default writing mode verbatim
`;

describe('policy grammar', () => {
  it('accepts permission statements', () => {
    expect(() => parsePolicy(sample1)).not.toThrow();
  });

  it('accepts letter release and custody transfer statements', () => {
    expect(() => parsePolicy(sample2)).not.toThrow();
  });

  it('accepts permission and default writing mode statements', () => {
    expect(() => parsePolicy(sample3)).not.toThrow();
  });

  it('accepts the handout sample policy', () => {
    expect(() => parsePolicy(handoutPolicy)).not.toThrow();
  });

  it('returns complete AST nodes for every statement type', () => {
    const ast = parsePolicy(`protocol maria:\nmay not read summary of entries tagged family\nrelease letter To my daughter to maria when date 2040-05-01\ntransfer custody to juan\ndefault writing mode lightfix`);
    const statements = ast.protocols[0].statements;

    expect(statements[0]).toEqual({ type: 'see', allow: false, kind: 'summary', by: 'tag', value: 'family', line: 2 });
    expect(statements[1]).toEqual({ type: 'release', title: 'To my daughter', to: 'maria', on: '2040-05-01', comparison: 'on', line: 3 });
    expect(statements[2]).toEqual({ type: 'custody', to: 'juan', line: 4 });
    expect(statements[3]).toEqual({ type: 'mode', mode: 'lightfix', line: 5 });
  });

  it.each([
    ['malformed identifier', 'protocol Maria:\nmay read summary of entries tagged family', 1, 10, 'lowercase identifier'],
    ['malformed date', 'protocol maria:\nrelease letter A to maria when date 2040/05/01', 2, 41, "Unknown character '/'."],
    ['missing required keyword', 'protocol maria\nmay read summary of entries tagged family', 2, 1, 'Expected ":"'],
    ['unsupported statement', 'protocol maria:\nexplode now', 2, 1, 'permission, letter release, custody transfer, or default writing mode'],
    ['bad access verb', 'protocol maria:\nmay watch summary of entries tagged family', 2, 5, '"see" or "read"'],
    ['bad information type', 'protocol maria:\nmay read everything of entries tagged family', 2, 10, '"existence" or "summary" (or "full" as currently accepted)'],
    ['bad topic condition', 'protocol maria:\nmay read summary of entries about family', 2, 29, '"mentioning" or "tagged"'],
    ['empty policy', '', 1, 1, 'Policy is empty'],
    ['empty protocol', 'protocol maria:', 1, 16, 'statement'],
  ])('reports class, location, and expected for %s', (_name, source, line, column, expected) => {
    try {
      parsePolicy(source);
      throw new Error('Expected parsePolicy to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(PolicySyntaxError);
      expect(error).toMatchObject({ line, column, expected });
    }
  });

  it('rejects an empty policy', () => {
    expect(() => parsePolicy('')).toThrow();
  });

  it('rejects an empty protocol', () => {
    const invalidPolicy = `
protocol maria:
`;

    expect(() => parsePolicy(invalidPolicy)).toThrow();
  });

  it('rejects a duplicate protocol', () => {
    const invalidPolicy = `
protocol maria:
    may read summary of entries tagged family

protocol maria:
    may read summary of entries tagged health
`;

    expect(() => parsePolicy(invalidPolicy)).toThrow();
  });

  it('rejects a letter recipient that does not match the protocol', () => {
    const invalidPolicy = `
protocol maria:
    release letter To my daughter to juan when date 2040-05-01
`;

    expect(() => parsePolicy(invalidPolicy)).toThrow();
  });

  it('rejects a custody condition', () => {
    const invalidPolicy = `
protocol juan:
    transfer custody to juan if trusteeunavailable
`;

    expect(() => parsePolicy(invalidPolicy)).toThrow();
  });

  it('rejects an unsupported writing mode', () => {
    const invalidPolicy = `
protocol juan:
    default writing mode automatic
`;

    expect(() => parsePolicy(invalidPolicy)).toThrow();
  });
});
