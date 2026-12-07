import { FakeReceiptValidator } from './fake.validator';
import { GooglePlayValidator } from './google-play.validator';
import type { ReceiptValidator } from './receipt-validator';

type Env = Record<string, string | undefined>;

/**
 * The fake validator is allowed only on a machine that says it is a
 * development or test box (NODE_ENV) and is not a soft-launch / production
 * server. NODE_ENV unset (as on the servers today) → not allowed.
 */
export function fakeValidatorAllowed(env: Env): boolean {
  return (
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') &&
    env.SOFT_LAUNCH !== 'true'
  );
}

/**
 * M18: picks the receipt validator from IAP_VALIDATOR (`google`, the
 * default, or `fake`). Fail closed: `fake` anywhere it is not allowed throws,
 * so the server does not start with fake receipts on.
 */
export function createReceiptValidator(
  env: Env = process.env,
): ReceiptValidator {
  const kind = env.IAP_VALIDATOR ?? 'google';
  if (kind === 'fake') {
    if (!fakeValidatorAllowed(env)) {
      throw new Error(
        'IAP_VALIDATOR=fake is refused: fake receipts run only with NODE_ENV=development or test (never production / soft launch)',
      );
    }
    return new FakeReceiptValidator(() => fakeValidatorAllowed(process.env));
  }
  if (kind !== 'google') {
    throw new Error(`IAP_VALIDATOR must be google or fake (got "${kind}")`);
  }
  return new GooglePlayValidator(
    env.GOOGLE_PLAY_PACKAGE_NAME ?? '',
    env.GOOGLE_PLAY_SERVICE_ACCOUNT ?? '',
  );
}
