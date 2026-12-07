import {
  parseTrustProxy,
  type TrustProxySetting,
} from '@/config/env/trust-proxy';

/** Fastify's own default, now explicit (P0.2.7.5). */
export const DEFAULT_BODY_LIMIT_BYTES = 1024 * 1024;

export type HardenedServerOptions = {
  trustProxy: TrustProxySetting;
  bodyLimit: number;
};

/**
 * FastifyAdapter options from env (P0.2.7.3, P0.2.7.5). ConfigModule has
 * already loaded and validated `.env` into process.env when main.ts runs.
 */
export function hardenedServerOptions(
  env: NodeJS.ProcessEnv = process.env,
): HardenedServerOptions {
  const limit = Number(env.HTTP_BODY_LIMIT_BYTES);
  return {
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    bodyLimit:
      Number.isInteger(limit) && limit >= 1024
        ? limit
        : DEFAULT_BODY_LIMIT_BYTES,
  };
}

/**
 * Helmet-style response headers for a JSON API (P0.2.7.5), set on every
 * reply including errors and 404s. HSTS only when the API is HTTPS-only.
 * Unity's UnityWebRequest ignores them; they protect browser callers.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'origin-agent-cluster': '?1',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-dns-prefetch-control': 'off',
  'x-download-options': 'noopen',
  'x-frame-options': 'DENY',
  'x-permitted-cross-domain-policies': 'none',
  'x-xss-protection': '0',
};

export const HSTS_HEADER = 'max-age=15552000; includeSubDomains';

type HookFastify = {
  addHook: (
    name: 'onRequest',
    hook: (
      req: unknown,
      reply: { header: (k: string, v: string) => unknown },
      done: () => void,
    ) => void,
  ) => unknown;
};

/** Registers the header hook. Call before any onRequest hook that replies early. */
export function registerSecurityHeaders(
  fastify: object,
  opts: { hsts: boolean },
): void {
  const headers: Record<string, string> = { ...SECURITY_HEADERS };
  if (opts.hsts) headers['strict-transport-security'] = HSTS_HEADER;
  (fastify as HookFastify).addHook('onRequest', (_req, reply, done) => {
    for (const [k, v] of Object.entries(headers)) reply.header(k, v);
    done();
  });
}
