import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { VivoxTokenDto } from './vivox-token.dto';

/** The same options as the global ValidationPipe in main.ts. */
const check = (plain: Record<string, unknown>) =>
  validate(plainToInstance(VivoxTokenDto, plain), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const FROM = 'sip:.example-issuer.1234567890.@example.vivox.com';
const GLOBAL = 'sip:confctl-g-example-issuer.global-chat@example.vivox.com';

describe('VivoxTokenDto (unit)', () => {
  it('accepts the client login body (SxVivoxTokens.RequestJson)', async () => {
    expect(await check({ action: 'login', from: FROM, ttl: 90 })).toHaveLength(
      0,
    );
  });

  it('accepts the client join body', async () => {
    expect(
      await check({ action: 'join', from: FROM, channel: GLOBAL, ttl: 90 }),
    ).toHaveLength(0);
  });

  it('accepts target (mute / kick); the service refuses the action', async () => {
    expect(
      await check({
        action: 'mute',
        from: FROM,
        channel: GLOBAL,
        target: FROM,
        ttl: 90,
      }),
    ).toHaveLength(0);
  });

  it('leaves missing fields to the service (400 VIVOX_BAD_REQUEST)', async () => {
    expect(await check({})).toHaveLength(0);
  });

  it.each([
    ['an unknown field', { action: 'login', from: FROM, key: 'x' }],
    ['ttl as a string', { action: 'login', from: FROM, ttl: '90' }],
    ['ttl as a fraction', { action: 'login', from: FROM, ttl: 1.5 }],
    ['from as a number', { action: 'login', from: 1 }],
    ['a too long from', { action: 'login', from: 'x'.repeat(513) }],
    ['a too long action', { action: 'x'.repeat(17), from: FROM }],
  ])('rejects %s', async (_, body) => {
    expect((await check(body)).length).toBeGreaterThan(0);
  });
});
