import { ThrottlerBehindProxyGuard } from './throttler-behind-proxy.guard';

describe('ThrottlerBehindProxyGuard tracker (P0.2.7.3)', () => {
  const guard = Object.create(
    ThrottlerBehindProxyGuard.prototype,
  ) as ThrottlerBehindProxyGuard;
  const track = (req: Record<string, unknown>) =>
    (
      guard as unknown as {
        getTracker: (r: Record<string, unknown>) => Promise<string>;
      }
    ).getTracker(req);

  it('keys a signed-in request by user, not by IP', async () => {
    await expect(track({ user: 'u1', ip: '10.0.0.1' })).resolves.toBe(
      'user:u1',
    );
  });

  it('keys an anonymous request by the Fastify-resolved IP', async () => {
    await expect(
      track({ ip: '203.0.113.7', ips: ['127.0.0.1', '1.2.3.4'] }),
    ).resolves.toBe('ip:203.0.113.7');
  });

  it('never reads X-Forwarded-For itself', async () => {
    await expect(
      track({
        ip: '198.51.100.2',
        headers: { 'x-forwarded-for': '6.6.6.6' },
      }),
    ).resolves.toBe('ip:198.51.100.2');
  });

  it('falls back to the socket address', async () => {
    await expect(track({ socket: { remoteAddress: '::1' } })).resolves.toBe(
      'ip:::1',
    );
  });
});
