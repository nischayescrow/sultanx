import {
  DEFAULT_BODY_LIMIT_BYTES,
  HSTS_HEADER,
  SECURITY_HEADERS,
  hardenedServerOptions,
  registerSecurityHeaders,
} from './http-hardening';

describe('hardenedServerOptions (P0.2.7.3, P0.2.7.5)', () => {
  it('trusts no proxy and keeps 1 MiB by default', () => {
    expect(hardenedServerOptions({})).toEqual({
      trustProxy: false,
      bodyLimit: DEFAULT_BODY_LIMIT_BYTES,
    });
  });

  it('reads TRUST_PROXY and HTTP_BODY_LIMIT_BYTES', () => {
    expect(
      hardenedServerOptions({
        TRUST_PROXY: '10.0.0.0/8',
        HTTP_BODY_LIMIT_BYTES: '262144',
      }),
    ).toEqual({ trustProxy: ['10.0.0.0/8'], bodyLimit: 262144 });
  });

  it('refuses TRUST_PROXY=true', () => {
    expect(() => hardenedServerOptions({ TRUST_PROXY: 'true' })).toThrow();
  });
});

describe('registerSecurityHeaders', () => {
  type Hook = (req: unknown, reply: unknown, done: () => void) => void;

  const run = (hsts: boolean) => {
    let hook: Hook | undefined;
    registerSecurityHeaders(
      {
        addHook: (_name: string, h: Hook) => {
          hook = h;
        },
      },
      { hsts },
    );
    const set: Record<string, string> = {};
    const done = jest.fn();
    hook!(
      {},
      {
        header: (k: string, v: string) => {
          set[k] = v;
        },
      },
      done,
    );
    expect(done).toHaveBeenCalledTimes(1);
    return set;
  };

  it('sets the helmet-style headers on every reply', () => {
    const set = run(false);
    expect(set).toEqual(SECURITY_HEADERS);
    expect(set['strict-transport-security']).toBeUndefined();
  });

  it('adds HSTS when the API is HTTPS-only', () => {
    expect(run(true)['strict-transport-security']).toBe(HSTS_HEADER);
  });
});
