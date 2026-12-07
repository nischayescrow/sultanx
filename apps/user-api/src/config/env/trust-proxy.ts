import { isIP } from 'node:net';

/** Fastify `trustProxy` value: off, a hop count, or trusted proxy addresses. */
export type TrustProxySetting = false | number | string[];

/** proxy-addr names Fastify accepts besides IPs and CIDRs. */
const PROXY_KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);

const isProxyAddress = (token: string): boolean => {
  if (PROXY_KEYWORDS.has(token)) return true;
  const [ip, prefix, extra] = token.split('/');
  const family = isIP(ip);
  if (!family || extra !== undefined) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (family === 4 ? 32 : 128);
};

/**
 * Parses `TRUST_PROXY` (P0.2.7.3). Empty or `false` = trust no proxy, so
 * `req.ip`/`req.protocol` come from the socket and X-Forwarded-* headers are
 * ignored. A number trusts that many hops; a comma list trusts those proxy
 * IPs/CIDRs (or loopback/linklocal/uniquelocal). `true` (trust everyone) is
 * rejected: it lets any direct client spoof its IP and protocol.
 */
export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = (raw ?? '').trim();
  if (value === '' || value.toLowerCase() === 'false') return false;
  if (value.toLowerCase() === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts every client; use a hop count or proxy IPs/CIDRs',
    );
  }
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops < 1 || hops > 10) {
      throw new Error('TRUST_PROXY hop count must be 1-10');
    }
    return hops;
  }
  const tokens = value.split(',').map((t) => t.trim());
  const bad = tokens.filter((t) => !isProxyAddress(t));
  if (bad.length > 0) {
    throw new Error(`TRUST_PROXY has invalid entries: ${bad.join(', ')}`);
  }
  return tokens;
}
