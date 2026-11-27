import { BadRequestException } from '@nestjs/common';

type Env = Record<string, string | undefined>;

/**
 * Dev-only fake Google link, for purchase tests in the Unity Editor.
 *
 * The Editor has no Google Play Games (the plugin falls back to DummyClient), so a
 * guest there can never link a real Google account, and guests cannot buy
 * (`guest_must_link`). On a local development server with fake receipts on,
 * `POST /auth/link/provider` therefore takes `auth_code: "fake.google.<id>"` and
 * stores `fake.google.<id>` as the Google row's authId (metaData.fake). Google is
 * never called for such a code.
 *
 * Fail closed, like the fake receipt validator:
 * - allowed only with NODE_ENV=development AND IAP_VALIDATOR=fake AND SOFT_LAUNCH
 *   not true, read on every request;
 * - anywhere else a `fake.google.` code is refused with 400 FAKE_GOOGLE_LINK_REFUSED
 *   before any Google call;
 * - `/auth/login/google` never takes one (sign-in stays real Google only).
 */
export const FAKE_GOOGLE_PREFIX = 'fake.google.';

/** Error code on a refused fake Google code (400). */
export const FAKE_GOOGLE_LINK_REFUSED = 'FAKE_GOOGLE_LINK_REFUSED';

const FAKE_GOOGLE_CODE = /^fake\.google\.[A-Za-z0-9_-]{8,64}$/;

/** True for anything shaped like a fake code (any case), so a variant can never slip through to Google. */
export function isFakeGoogleCode(code: unknown): boolean {
  return (
    typeof code === 'string' &&
    code.trim().toLowerCase().startsWith(FAKE_GOOGLE_PREFIX)
  );
}

/** Local development server with fake receipts on, and not a soft-launch box. */
export function fakeGoogleLinkAllowed(env: Env = process.env): boolean {
  return (
    env.NODE_ENV === 'development' &&
    env.IAP_VALIDATOR === 'fake' &&
    env.SOFT_LAUNCH !== 'true'
  );
}

/** The authId for an accepted fake code, or null when this server refuses it. */
export function fakeGoogleAuthId(
  code: string,
  env: Env = process.env,
): string | null {
  return fakeGoogleLinkAllowed(env) && FAKE_GOOGLE_CODE.test(code)
    ? code
    : null;
}

export function fakeGoogleRefused(): BadRequestException {
  return new BadRequestException({
    code: FAKE_GOOGLE_LINK_REFUSED,
    message:
      'Fake Google codes are accepted only for linking on a local development server',
  });
}
