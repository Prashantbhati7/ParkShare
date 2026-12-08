import { describe, expect, it } from 'vitest';
import { extractSessionIdFromJwt } from '../../stores/authStore';

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeJwtWithPayload(payload: Record<string, unknown>): string {
  const header = toBase64Url(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

describe('extractSessionIdFromJwt', () => {
  it('extracts sid claim from JWT payload', () => {
    const token = makeJwtWithPayload({
      sub: 'user-1',
      sid: 'fam-abc-123',
      capabilities: ['booking'],
    });
    expect(extractSessionIdFromJwt(token)).toBe('fam-abc-123');
  });

  it('returns null for missing or malformed tokens', () => {
    expect(extractSessionIdFromJwt(null)).toBeNull();
    expect(extractSessionIdFromJwt(undefined)).toBeNull();
    expect(extractSessionIdFromJwt('not-a-jwt')).toBeNull();
  });
});
