import { AccessDenied } from '../../src/common/access-denied';
import { describe, expect, it } from '@jest/globals';
import { AmbiguousName } from '../../src/common/ambiguous-name';
import { PolicySyntaxError } from '../../src/policy/policy-syntax-error';
import { TamperDetected } from '../../src/storage/types';

describe('typed domain errors', () => {
  it('AccessDenied hides its reason from the message', () => {
    const e = new AccessDenied('no grant for user 123');
    expect(e).toBeInstanceOf(AccessDenied);
    expect(e.message).toBe('ACCESS_DENIED');
    expect(e.message).not.toContain('123');
  });

  it('AmbiguousName hides the reference from the message', () => {
    const e = new AmbiguousName('@sam');
    expect(e).toBeInstanceOf(AmbiguousName);
    expect(e.message).not.toContain('sam');
  });

  it('TamperDetected exists and is an Error', () => {
    const e = new TamperDetected('entry-1');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('TamperDetected');
  });

  it('PolicySyntaxError exists and is an Error', () => {
    const e = new PolicySyntaxError('expected X', 3, 7);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PolicySyntaxError');
  });
});