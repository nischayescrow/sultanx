import { FakeReceiptValidator } from './fake.validator';
import { GooglePlayValidator } from './google-play.validator';
import { ReceiptValidatorError } from './receipt-validator';
import {
  createReceiptValidator,
  fakeValidatorAllowed,
} from './validator.factory';

describe('M18 receipt validator selection (fail closed)', () => {
  it('defaults to the Google Play validator', () => {
    expect(createReceiptValidator({})).toBeInstanceOf(GooglePlayValidator);
    expect(createReceiptValidator({ IAP_VALIDATOR: 'google' }).name).toBe(
      'google',
    );
  });

  it('production refuses the fake validator (the server does not start)', () => {
    expect(() =>
      createReceiptValidator({
        IAP_VALIDATOR: 'fake',
        NODE_ENV: 'production',
      }),
    ).toThrow(/refused/);
  });

  it('refuses fake without NODE_ENV (the servers set none) and on soft launch', () => {
    expect(() => createReceiptValidator({ IAP_VALIDATOR: 'fake' })).toThrow(
      /refused/,
    );
    expect(() =>
      createReceiptValidator({
        IAP_VALIDATOR: 'fake',
        NODE_ENV: 'development',
        SOFT_LAUNCH: 'true',
      }),
    ).toThrow(/refused/);
    expect(fakeValidatorAllowed({ NODE_ENV: 'staging' })).toBe(false);
  });

  it('allows fake on development / test only', () => {
    expect(
      createReceiptValidator({ IAP_VALIDATOR: 'fake', NODE_ENV: 'test' }),
    ).toBeInstanceOf(FakeReceiptValidator);
    expect(
      fakeValidatorAllowed({ NODE_ENV: 'development', SOFT_LAUNCH: 'false' }),
    ).toBe(true);
  });

  it('rejects an unknown validator name', () => {
    expect(() => createReceiptValidator({ IAP_VALIDATOR: 'apple' })).toThrow(
      /google or fake/,
    );
  });

  it('a fake validator refuses every call once its environment is not allowed', async () => {
    let allowed = true;
    const v = new FakeReceiptValidator(() => allowed);
    await expect(
      v.validateProduct('rg_099', 'fake.rg_099.abcd1234'),
    ).resolves.toMatchObject({ state: 'purchased' });
    allowed = false;
    await expect(
      v.validateProduct('rg_099', 'fake.rg_099.abcd1234'),
    ).rejects.toBeInstanceOf(ReceiptValidatorError);
    expect(() => v.voidToken('fake.rg_099.abcd1234')).toThrow(
      ReceiptValidatorError,
    );
  });

  it('fake tokens: purchased / pending / cancelled / test / wrong product', async () => {
    const v = new FakeReceiptValidator(() => true);
    await expect(
      v.validateProduct('rg_999', 'fake-pending.rg_999.t0001'),
    ).resolves.toMatchObject({ state: 'pending' });
    await expect(
      v.validateProduct('rg_999', 'fake-cancelled.rg_999.t0001'),
    ).resolves.toMatchObject({ state: 'cancelled' });
    await expect(
      v.validateProduct('rg_999', 'fake-test.rg_999.t0001'),
    ).resolves.toMatchObject({ state: 'purchased', isTest: true });
    await expect(
      v.validateProduct('rg_999', 'fake.rg_099.t0001'),
    ).rejects.toMatchObject({ reason: 'invalid_token' });
    await expect(
      v.validateProduct('rg_999', 'GPA.1234-5678'),
    ).rejects.toMatchObject({ reason: 'invalid_token' });
  });

  it('Google Play without credentials answers not_configured (purchases 503)', async () => {
    const v = new GooglePlayValidator('', '');
    await expect(
      v.validateProduct('rg_099', 'some-real-token-xyz'),
    ).rejects.toMatchObject({ reason: 'not_configured' });
  });
});
