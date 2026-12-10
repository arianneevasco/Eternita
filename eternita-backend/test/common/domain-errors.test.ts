import { AccessDenied } from '../../src/common/access-denied';
import { describe, expect, it, jest } from '@jest/globals';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
jest.mock('@nestjs/common', () => ({
  ArgumentsHost: class {}, Catch: () => (target: unknown) => target,
  ExceptionFilter: class {}, HttpException: class extends Error {},
  HttpStatus: { OK: 200, BAD_REQUEST: 400, INTERNAL_SERVER_ERROR: 500 },
}));
import { AmbiguousName } from '../../src/common/ambiguous-name';
import { PolicySyntaxError } from '../../src/policy/policy-syntax-error';
import { TamperDetected } from '../../src/storage/types';
import { HttpExceptionFilter } from '../../src/common/http-exception.filter';
import { CLIENT_MESSAGES } from '../../src/config/error-messages.constants';

describe('typed domain errors', () => {
  it('keeps literal HttpException messages out of source files', () => {
    const sourceRoot = join(process.cwd(), 'src');
    const scan = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
      .flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return scan(path);
        if (!entry.isFile() || !entry.name.endsWith('.ts') || path.endsWith(join('config', 'error-messages.constants.ts'))) return [];
        const source = readFileSync(path, 'utf8');
        return [...source.matchAll(/new\s+\w*(?:Http)?Exception\s*\(\s*(?:(['"`])|{[\s\S]{0,300}?\bmessage\s*:\s*(['"`]))/g)]
          .map((match) => `${path}: ${match[0]}`);
      });

    expect(scan(sourceRoot)).toEqual([]);
  });

  it('maps each typed failure to a catalog message without protected content', () => {
    const filter = new HttpExceptionFilter();
    const cases = [
      [new AccessDenied('private reason: SECRET_ENTRY'), 200, CLIENT_MESSAGES.ACCESS_DENIED],
      [new AmbiguousName('private person: SECRET_PERSON'), 400, CLIENT_MESSAGES.AMBIGUOUS_NAME_OWNER],
      [new TamperDetected('SECRET_ENTRY'), 200, CLIENT_MESSAGES.TAMPER_DETECTED],
      [new PolicySyntaxError('secret policy text: SECRET_POLICY', 3, 7, 'secret token'), 400, CLIENT_MESSAGES.POLICY_SYNTAX_OWNER],
    ] as const;
    for (const [exception, expectedStatus, expectedMessage] of cases) {
      let status = 0;
      let body: any;
      const host = {
        switchToHttp: () => ({ getResponse: () => ({
          status: (code: number) => ({ json: (value: unknown) => { status = code; body = value; } }),
        }) }),
      } as any;
      filter.catch(exception, host);
      expect(status).toBe(expectedStatus);
      expect(body.message).toBe(expectedMessage);
      expect(JSON.stringify(body)).not.toMatch(/SECRET_ENTRY|SECRET_PERSON|SECRET_POLICY|secret token/);
    }
  });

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
