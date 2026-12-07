import { BadRequestException } from '@nestjs/common';

type Env = Record<string, string | undefined>;

/**
 * Fake Google link, for tests in the Unity Editor.
 *
 * The Editor has no Google Play Games (the plugin falls back to DummyClient), so a
 * guest there can never link a real Google account, and guests cannot buy
 * (`guest_must_link`). `POST /auth/link/provider` therefore takes
 * `auth_code: "fake.google.<id>"` on the servers below and stores
 * `fake.google.<id>` as the Google row's authId (metaData.fake). Google is never
 * called for such a code.
 *
 * Fail closed, like the fake receipt validator. A fake code links only:
 * - on a local development server with fake receipts on: NODE_ENV=development AND
 *   IAP_VALIDATOR=fake; or
 * - for a Captain whose 10-digit Player ID is listed in FAKE_GOOGLE_LINK_PLAYER_IDS
 *   (comma / space separated; empty or unset = nobody), on a server that is not
 *   NODE_ENV=production. This is the shared test server's switch (user decision
 *   2026-12-01: Editor link tests against the live test server, listed test
 *   accounts only). The server refuses to start with the list set and
 *   NODE_ENV=production (env.validation.ts); the shared servers leave NODE_ENV
 *   unset, so on them the list itself is the switch: never set it on production.
 * Never with SOFT_LAUNCH=true. Every rule is read on every request. Anywhere else a
 * `fake.google.` code is refused with 400 FAKE_GOOGLE_LINK_REFUSED before any
 * Google call, and `/auth/login/google` never takes one (sign-in stays real Google
 * only, so a fake-linked account signs in again only through its session).
 */
export const FAKE_GOOGLE_PREFIX = 'fake.google.';

/** Error code on a refused fake Google code (400). */
export const FAKE_GOOGLE_LINK_REFUSED = 'FAKE_GOOGLE_LINK_REFUSED';

/** Env key: Player IDs that may link a fake Google account on a non-production server. */
export const FAKE_GOOGLE_LINK_PLAYER_IDS = 'FAKE_GOOGLE_LINK_PLAYER_IDS';

const FAKE_GOOGLE_CODE = /^fake\.google\.[A-Za-z0-9_-]{8,64}$/;

/** A Player ID as the profile shows it: exactly 10 digits. */
const PLAYER_ID = /^\d{10}$/;

/** True for anything shaped like a fake code (any case), so a variant can never slip through to Google. */
export function isFakeGoogleCode(code: unknown): boolean {
  return (
    typeof code === 'string' &&
    code.trim().toLowerCase().startsWith(FAKE_GOOGLE_PREFIX)
  );
}

/**
 * The list's entries split on commas / whitespace; `bad` = entries that are not a
 * 10-digit Player ID (env.validation.ts refuses to start with any).
 */
export function parseFakeLinkPlayerIds(raw: string | undefined): {
  ids: Set<string>;
  bad: string[];
} {
  const ids = new Set<string>();
  const bad: string[] = [];
  for (const part of (raw ?? '').split(/[\s,]+/)) {
    if (!part) continue;
    if (PLAYER_ID.test(part)) ids.add(part);
    else bad.push(part);
  }
  return { ids, bad };
}

/** Local development server with fake receipts on, and not a soft-launch box. */
export function fakeGoogleLinkAllowed(env: Env = process.env): boolean {
  return (
    env.NODE_ENV === 'development' &&
    env.IAP_VALIDATOR === 'fake' &&
    env.SOFT_LAUNCH !== 'true'
  );
}

/** A listed test Captain on a non-production, non-soft-launch server. */
export function fakeGoogleLinkListed(
  playerId: string | null | undefined,
  env: Env = process.env,
): boolean {
  if (!playerId || env.NODE_ENV === 'production' || env.SOFT_LAUNCH === 'true')
    return false;
  return parseFakeLinkPlayerIds(env[FAKE_GOOGLE_LINK_PLAYER_IDS]).ids.has(
    playerId,
  );
}

/**
 * The authId for an accepted fake code, or null when this server refuses it for
 * this Captain (`playerId` = the linking account's 10-digit Player ID).
 */
export function fakeGoogleAuthId(
  code: string,
  env: Env = process.env,
  playerId?: string | null,
): string | null {
  if (!FAKE_GOOGLE_CODE.test(code)) return null;
  return fakeGoogleLinkAllowed(env) || fakeGoogleLinkListed(playerId, env)
    ? code
    : null;
}

export function fakeGoogleRefused(): BadRequestException {
  return new BadRequestException({
    code: FAKE_GOOGLE_LINK_REFUSED,
    message:
      'Fake Google codes are accepted only for linking on a local development server or for listed test accounts',
  });
}
