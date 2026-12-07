import { parseTrustProxy } from './trust-proxy';
import { validate } from './env.validation';

describe('parseTrustProxy (P0.2.7.3)', () => {
  it('defaults to trusting no proxy', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy(' false ')).toBe(false);
  });

  it('rejects trust-everyone', () => {
    expect(() => parseTrustProxy('true')).toThrow(/trusts every client/);
    expect(() => parseTrustProxy('TRUE')).toThrow();
  });

  it('accepts a hop count of 1-10', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('2')).toBe(2);
    expect(() => parseTrustProxy('0')).toThrow(/1-10/);
    expect(() => parseTrustProxy('11')).toThrow(/1-10/);
  });

  it('accepts proxy IPs, CIDRs and proxy-addr names', () => {
    expect(
      parseTrustProxy('127.0.0.1, 10.0.0.0/8,::1,fd00::/8,loopback'),
    ).toEqual(['127.0.0.1', '10.0.0.0/8', '::1', 'fd00::/8', 'loopback']);
  });

  it('rejects anything else', () => {
    for (const bad of [
      '*',
      'nginx',
      '10.0.0.0/33',
      '1.2.3.4/8/1',
      '::1/129',
      '1.2.3',
    ]) {
      expect(() => parseTrustProxy(bad)).toThrow(/invalid entries/);
    }
  });
});

describe('env validation for proxy + body limit', () => {
  /** Placeholder values for the required keys; no real config. */
  const base: Record<string, string> = Object.fromEntries(
    [
      'PORT',
      'MONGODB_URI',
      'REDIS_URI',
      'REDIS_HOST',
      'REDIS_PORT',
      'REDIS_USERNAME',
      'REDIS_PASSWORD',
      'CACHE_TTL',
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      'ACCESS_TOKEN_SECRET',
      'ACCESS_TOKEN_EXPIRES_IN',
      'REFRESH_TOKEN_SECRET',
      'REFRESH_TOKEN_EXPIRES_IN',
      'FIREBASE_PROJECT_ID',
      'FIREBASE_CLIENT_EMAIL',
      'FIREBASE_PRIVATE_KEY',
      'APPLE_CLIENT_ID',
      'LEVEL_BASE_XP',
      'LEVEL_MUTIPLIER',
      'DEFAULT_LANGUAGE',
      'THROTTLE_SHORT_TTL_MS',
      'THROTTLE_SHORT_LIMIT',
      'THROTTLE_TTL_MS',
      'THROTTLE_LIMIT',
    ].map((k) => [k, 'x']),
  );

  it('defaults TRUST_PROXY to false and the body limit to 1 MiB', () => {
    const env = validate({ ...base });
    expect(env.TRUST_PROXY).toBe('false');
    expect(env.HTTP_BODY_LIMIT_BYTES).toBe('1048576');
  });

  it('rejects TRUST_PROXY=true and a tiny body limit', () => {
    expect(() => validate({ ...base, TRUST_PROXY: 'true' })).toThrow(
      /TRUST_PROXY/,
    );
    expect(() => validate({ ...base, HTTP_BODY_LIMIT_BYTES: '10' })).toThrow(
      /HTTP_BODY_LIMIT_BYTES/,
    );
  });

  it('HTTPS_ONLY needs a trusted proxy (X-Forwarded-Proto)', () => {
    expect(() => validate({ ...base, HTTPS_ONLY: 'true' })).toThrow(
      /TRUST_PROXY/,
    );
    const ok = validate({ ...base, HTTPS_ONLY: 'true', TRUST_PROXY: '1' });
    expect(ok.TRUST_PROXY).toBe('1');
  });
});
