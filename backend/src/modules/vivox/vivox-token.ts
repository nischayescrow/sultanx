import { createHmac } from 'crypto';

/**
 * Vivox Access Tokens (VAT) for `POST /vivox/token` (A27 / Security_Pass L1).
 * Contract: docs/release/Vivox_Token_API.md in the workspace (§3 checks, §4
 * token). Pure functions: no key, token or env read happens here.
 */

export const VIVOX_ACTIONS = ['login', 'join', 'mute', 'kick', 'trxn'] as const;
export type VivoxAction = (typeof VIVOX_ACTIONS)[number];

/** The game signs only these; `mute` / `kick` / `trxn` are refused (§3.3). */
export const VIVOX_ALLOWED_ACTIONS: readonly VivoxAction[] = ['login', 'join'];

export const VIVOX_TTL_DEFAULT_S = 90;
export const VIVOX_TTL_MIN_S = 30;
export const VIVOX_TTL_MAX_S = 300;

/** `VivoxManager.SanitizeChannelName`: these characters are kept, ≤ 180. */
const CHANNEL_NAME_MAX = 180;
const ROOM_PART = /^[A-Za-z0-9=+\-_.!~()]+$/;
/** A Unity environment id segment (a UUID), optional on both URIs. */
const ENV_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VivoxClaims {
  iss: string;
  exp: number;
  vxa: VivoxAction;
  vxi: number;
  f: string;
  t?: string;
  sub?: string;
}

const b64url = (s: string | Buffer): string =>
  Buffer.from(s).toString('base64url');

/**
 * `base64url("{}") . base64url(payload) . base64url(HMAC-SHA256(key, head))`,
 * no padding. Claims are written in the contract's order (iss, exp, vxa, vxi,
 * f, t, sub) and absent ones are left out.
 */
export function signVivoxToken(key: string, claims: VivoxClaims): string {
  const ordered: Record<string, unknown> = {
    iss: claims.iss,
    exp: claims.exp,
    vxa: claims.vxa,
    vxi: claims.vxi,
    f: claims.f,
  };
  if (claims.t !== undefined) ordered.t = claims.t;
  if (claims.sub !== undefined) ordered.sub = claims.sub;
  const head = `${b64url('{}')}.${b64url(JSON.stringify(ordered))}`;
  const sig = createHmac('sha256', key).update(head).digest();
  return `${head}.${b64url(sig)}`;
}

/** The SDK's TTL, clamped to 30–300 s; 90 when missing or not a number. */
export function clampVivoxTtl(ttl: unknown): number {
  if (typeof ttl !== 'number' || !Number.isFinite(ttl)) {
    return VIVOX_TTL_DEFAULT_S;
  }
  return Math.min(VIVOX_TTL_MAX_S, Math.max(VIVOX_TTL_MIN_S, Math.floor(ttl)));
}

/**
 * The player id in a user URI `sip:.{issuer}.{playerId}.@{domain}` (or
 * `sip:.{issuer}.{playerId}.{envId}.@{domain}`), when the issuer and domain
 * are ours; else null.
 */
export function vivoxUserOf(
  uri: string,
  issuer: string,
  domain: string,
): string | null {
  const prefix = `sip:.${issuer}.`;
  const suffix = `.@${domain}`;
  if (!uri.startsWith(prefix) || !uri.endsWith(suffix)) return null;
  const middle = uri.slice(prefix.length, uri.length - suffix.length);
  const parts = middle.split('.');
  if (parts.length === 2 && ENV_ID.test(parts[1])) parts.pop();
  if (parts.length !== 1 || !/^[A-Za-z0-9_-]+$/.test(parts[0])) return null;
  return parts[0];
}

export interface VivoxChannel {
  /** `g` group, `e` echo, `d` positional. */
  type: string;
  name: string;
}

/**
 * Type and name of a channel URI `sip:confctl-{g|e|d}-{issuer}.{name}@{domain}`
 * (or `….{name}.{envId}@{domain}`), when the issuer and domain are ours; else
 * null.
 */
export function vivoxChannelOf(
  uri: string,
  issuer: string,
  domain: string,
): VivoxChannel | null {
  const m = /^sip:confctl-([a-z])-(.+)@(.+)$/.exec(uri);
  if (!m || m[3] !== domain || !m[2].startsWith(`${issuer}.`)) return null;
  let name = m[2].slice(issuer.length + 1);
  const dot = name.lastIndexOf('.');
  if (dot > 0 && ENV_ID.test(name.slice(dot + 1))) name = name.slice(0, dot);
  if (name.length === 0 || name.length > CHANNEL_NAME_MAX) return null;
  return { type: m[1], name };
}

export type VivoxChannelKind = 'global' | 'match-voice' | 'match-text';

/**
 * The game's channels (client cs 880, `VivoxManager`): `global-chat`,
 * `match-{room}` and `privatematch-{room}`. Null for any other name.
 */
export function vivoxChannelKind(name: string): VivoxChannelKind | null {
  if (name === 'global-chat') return 'global';
  const room = (p: string) =>
    name.startsWith(p) &&
    name.length > p.length &&
    ROOM_PART.test(name.slice(p.length));
  if (room('privatematch-')) return 'match-text';
  if (room('match-')) return 'match-voice';
  return null;
}
