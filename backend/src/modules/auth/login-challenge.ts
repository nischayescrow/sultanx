import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived proof that the password step passed when a second step is
 * still needed (new password after an ADM-47 reset). HMAC-signed `{u, exp}`;
 * no session exists until the second step succeeds.
 */
export function signChallenge(
  userId: string,
  keyMaterial: string,
  ttlMs: number,
  now: number = Date.now(),
): string {
  const body = Buffer.from(
    JSON.stringify({ u: userId, exp: now + ttlMs, p: 'pwd' }),
  ).toString('base64url');

  return `${body}.${mac(body, keyMaterial)}`;
}

export function readChallenge(
  token: string,
  keyMaterial: string,
  now: number = Date.now(),
): string | null {
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(sig, mac(body, keyMaterial))) return null;
  
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as {
      u?: string;
      exp?: number;
      p?: string;
    };
    if (claims.p !== 'pwd' || !claims.u || !claims.exp || claims.exp < now) {
      return null;
    }
    return claims.u;
  } catch {
    return null;
  }
}

function mac(body: string, keyMaterial: string): string {
  return createHmac('sha256', `${keyMaterial}:admin-login-challenge`)
    .update(body)
    .digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
