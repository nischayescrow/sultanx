import { ConflictException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { versionStatus } from '@/modules/config/app-status';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import type { RedisService } from '@/modules/redis/redis.service';
import { VersionPolicyService } from './version-policy.service';

function lockRedis() {
  const held = new Set<string>();
  return {
    tryLock: jest.fn(async (key: string) => {
      if (held.has(key)) return false;
      held.add(key);
      return true;
    }),
    unlock: jest.fn(async (key: string) => held.delete(key)),
  };
}

describe('VersionPolicyService (P8.2.3, MV-R6–R10)', () => {
  let config: RemoteConfigService;
  let clock: ClockService;
  let now: Date;
  let redis: ReturnType<typeof lockRedis>;
  let service: VersionPolicyService;

  beforeEach(async () => {
    const r = fakeRedis();
    clock = new ClockService();
    now = new Date('2026-10-01T10:00:00Z');
    jest.spyOn(clock, 'now').mockImplementation(() => now);
    config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      r.service as never,
      r.client as never,
      { record: async () => undefined } as never,
      clock,
    );
    await config.onModuleInit();
    redis = lockRedis();
    service = new VersionPolicyService(
      config,
      clock,
      redis as unknown as RedisService,
    );
  });

  it('a release is latest + recommended at once and the MSV 14 days later', async () => {
    await service.update({ msv: 100 }, { actorId: 'a' });
    const after = await service.registerRelease(
      { build: 110 },
      { actorId: 'a' },
    );
    expect(after).toMatchObject({ msv: 100, recommended: 110, latest: 110 });
    expect(after.releases).toEqual([
      { build: 110, released_at: '2026-10-01T10:00:00.000Z' },
    ]);
    // Soft nudge meanwhile for 100–109.
    expect(versionStatus(105, after)).toEqual({
      update_required: false,
      update_recommended: true,
    });

    now = new Date('2026-10-15T09:59:00Z');
    expect(await service.promoteDue()).toBeNull();

    now = new Date('2026-10-15T10:00:00Z');
    expect(await service.promoteDue()).toBe(110);
    const policy = await config.get('version_policy');
    expect(policy.msv).toBe(110);
    expect(versionStatus(109, policy).update_required).toBe(true);

    // Second run: nothing due.
    expect(await service.promoteDue()).toBeNull();
    expect(redis.unlock).toHaveBeenCalled();
  });

  it('admin can raise the MSV at once (security/economy fix)', async () => {
    await service.registerRelease({ build: 120 }, {});
    const next = await service.update(
      { msv: 120, reason: 'exploit fix' },
      { actorId: 'a' },
    );
    expect(next.msv).toBe(120);
    expect(versionStatus(119, next).update_required).toBe(true);
  });

  it('store URLs are set per platform', async () => {
    const next = await service.update(
      { store_urls: { ios: 'https://apps.apple.com/app/id1' } },
      {},
    );
    expect(next.store_urls).toEqual({
      android: null,
      ios: 'https://apps.apple.com/app/id1',
    });
  });

  it('rejects a duplicate release or one at/below the MSV', async () => {
    await service.update({ msv: 100 }, {});
    await expect(
      service.registerRelease({ build: 100 }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    await service.registerRelease({ build: 101 }, {});
    await expect(
      service.registerRelease({ build: 101 }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('an invalid order (msv > recommended) is a 400 from the schema', async () => {
    await service.update({ recommended: 50, latest: 50 }, {});
    await expect(service.update({ msv: 60 }, {})).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CONFIG_INVALID' }),
    });
  });

  it('another replica holding the lock skips the run', async () => {
    await redis.tryLock('version-policy:auto-msv');
    expect(await service.promoteDue()).toBeNull();
  });
});
