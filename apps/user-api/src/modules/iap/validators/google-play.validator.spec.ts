import { GoogleAuth } from 'google-auth-library';
import {
  describeGoogleError,
  GooglePlayValidator,
  isTokenEndpointError,
} from './google-play.validator';
import { ReceiptValidatorError } from './receipt-validator';

/** A gaxios-shaped error as google-auth-library throws it (no real token or key). */
const gaxios = (url: string, status: number, data: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    config: { url },
    response: { status, config: { url }, data },
  });

const PLAY =
  'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.sultanx.royaldrift/purchases/products/rg_999/tokens/t';
const TOKEN = 'https://oauth2.googleapis.com/token';

const playPermission = gaxios(PLAY, 401, {
  error: {
    code: 401,
    message:
      'The current user has insufficient permissions to perform the requested operation.',
    errors: [{ reason: 'permissionDenied' }],
  },
});
const badKey = gaxios(TOKEN, 400, {
  error: 'invalid_grant',
  error_description: 'Invalid JWT Signature.',
});

describe('Google Play errors name their real cause (log: "iap validation unavailable")', () => {
  it('a Play 401 says permission denied, from androidpublisher', () => {
    const s = describeGoogleError(playPermission);
    expect(s).toContain('401');
    expect(s).toContain('androidpublisher.googleapis.com');
    expect(s).toContain('permissionDenied');
    expect(s).toContain('insufficient permissions');
    expect(isTokenEndpointError(playPermission)).toBe(false);
  });

  it('a token-endpoint failure says invalid_grant, from oauth2 (the key)', () => {
    const s = describeGoogleError(badKey);
    expect(s).toContain('400');
    expect(s).toContain('oauth2.googleapis.com');
    expect(s).toContain('invalid_grant: Invalid JWT Signature.');
    expect(isTokenEndpointError(badKey)).toBe(true);
  });

  it('a network error with no response still reads', () => {
    expect(describeGoogleError(new Error('socket hang up'))).toBe(
      'network · socket hang up',
    );
  });

  describe('GooglePlayValidator.validateProduct', () => {
    afterEach(() => jest.restoreAllMocks());

    const validatorFailingWith = (error: Error) => {
      jest.spyOn(GoogleAuth.prototype, 'getClient').mockResolvedValue({
        request: jest.fn().mockRejectedValue(error),
      } as never);
      return new GooglePlayValidator(
        'com.sultanx.royaldrift',
        JSON.stringify({ client_email: 'sa@example.iam', private_key: 'x' }),
      );
    };

    it('a Play 401 stays retryable (purchase kept pending) and logs the reason', async () => {
      const v = validatorFailingWith(playPermission);
      const err = await v.validateProduct('rg_999', 't').catch((e) => e);
      expect(err).toBeInstanceOf(ReceiptValidatorError);
      expect((err as ReceiptValidatorError).reason).toBe('unavailable');
      expect((err as Error).message).toContain('permissionDenied');
    });

    it('a bad key (token 400) is retryable, never "invalid purchase token"', async () => {
      const v = validatorFailingWith(badKey);
      const err = await v.validateProduct('rg_999', 't').catch((e) => e);
      expect((err as ReceiptValidatorError).reason).toBe('unavailable');
      expect((err as Error).message).toContain('invalid_grant');
    });

    it('a Play 400 on the purchase is still an invalid token', async () => {
      const v = validatorFailingWith(
        gaxios(PLAY, 400, { error: { message: 'Invalid Value' } }),
      );
      const err = await v.validateProduct('rg_999', 't').catch((e) => e);
      expect((err as ReceiptValidatorError).reason).toBe('invalid_token');
    });
  });
});
