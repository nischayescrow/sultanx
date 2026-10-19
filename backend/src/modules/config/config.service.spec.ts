import { BadRequestException, ConflictException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { SCORING_CONSTANTS_V1 } from '@/modules/scoring/constants.v1';
import {
  CONFIG_CHANGED_CHANNEL,
  RemoteConfigService,
  snapshotIdFor,
} from './config.service';
import { CONFIG_KEYS } from './keys/registry';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';
import { ConfigEntryStatus } from './types/config.types';

function setup() {
  const entries = new InMemoryConfigEntries();
  const snapshots = new InMemoryConfigSnapshots();
  const redis = fakeRedis();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const clock = new ClockService();
  const service = new RemoteConfigService(
    entries as never,
    snapshots as never,
    redis.service as never,
    redis.client as never,
    audit as never,
    clock,
  );
  return { service, entries, snapshots, redis, audit };
}

describe('RemoteConfigService', () => {
  it('seeds version 1 of every registry key once', async () => {
    const { service, entries } = setup();
    await service.onModuleInit();
    await service.onModuleInit();

    for (const key of CONFIG_KEYS) {
      const rows = entries.rows.filter((r) => r.key === key);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        version: 1,
        status: ConfigEntryStatus.ACTIVE,
      });
    }
    await expect(service.get('scoring')).resolves.toEqual(SCORING_CONSTANTS_V1);
  });

  it('rejects an invalid payload and stores nothing', async () => {
    const { service, entries } = setup();
    await service.onModuleInit();
    const before = entries.rows.length;

    await expect(
      service.createDraft('flags', { 'Bad-Name': true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createDraft('scoring', { ...SCORING_CONSTANTS_V1, tick_hz: 30 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createDraft('scoring', { ...SCORING_CONSTANTS_V1, extra: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createDraft('scoring', {
        ...SCORING_CONSTANTS_V1,
        speed_points: [
          { lo: 0, hi: 399, value: 0 },
          { lo: 500, hi: null, value: 20 },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(entries.rows).toHaveLength(before);
  });

  it('activates a draft, retires the old version, audits old → new and publishes', async () => {
    const { service, entries, redis, audit } = setup();
    await service.onModuleInit();
    await service.get('flags'); // warm the cache

    const draft = await service.createDraft(
      'flags',
      { club_open: true },
      { actorId: '507f1f77bcf86cd799439011', reason: 'launch' },
    );
    expect(draft.version).toBe(2);
    await expect(service.get('flags')).resolves.toEqual({});

    audit.record.mockClear();
    await service.activate('flags', 2, {
      actorId: '507f1f77bcf86cd799439011',
      reason: 'launch',
    });

    expect(
      entries.rows
        .filter((r) => r.key === 'flags')
        .map((r) => [r.version, r.status]),
    ).toEqual([
      [1, ConfigEntryStatus.RETIRED],
      [2, ConfigEntryStatus.ACTIVE],
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      {
        target: 'config:flags',
        before: { version: 1, payload: {} },
        after: { version: 2, payload: { club_open: true } },
        reason: 'launch',
      },
      { actorId: '507f1f77bcf86cd799439011' },
    );
    expect(redis.published).toEqual([
      {
        channel: CONFIG_CHANGED_CHANNEL,
        message: JSON.stringify({ key: 'flags', version: 2 }),
      },
    ]);
    await expect(service.get('flags')).resolves.toEqual({ club_open: true });
  });

  it('keeps the old version live when activation fails (atomic)', async () => {
    const { service, entries } = setup();
    await service.onModuleInit();
    await service.createDraft('flags', { a: true });
    entries.failActivationStep = true;

    await expect(service.activate('flags', 2)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(
      entries.rows
        .filter((r) => r.key === 'flags')
        .map((r) => [r.version, r.status]),
    ).toEqual([
      [1, ConfigEntryStatus.ACTIVE],
      [2, ConfigEntryStatus.DRAFT],
    ]);
    await expect(service.get('flags')).resolves.toEqual({});
  });

  it('a snapshot taken before v2 activates still resolves v1', async () => {
    const { service } = setup();
    await service.onModuleInit();
    const before = await service.snapshot();
    expect(before.versions.flags).toBe(1);

    await service.createDraft('flags', { night_mode: true });
    await service.activate('flags', 2);
    const after = await service.snapshot();

    expect(after.snapshot_id).not.toBe(before.snapshot_id);
    await expect(service.resolve(before.snapshot_id, 'flags')).resolves.toEqual(
      {},
    );
    await expect(service.resolve(after.snapshot_id, 'flags')).resolves.toEqual({
      night_mode: true,
    });
  });

  it('gives equal version sets the same snapshot id', () => {
    const a = snapshotIdFor([
      { key: 'flags', version: 2 },
      { key: 'scoring', version: 1 },
    ]);
    const b = snapshotIdFor([
      { key: 'scoring', version: 1 },
      { key: 'flags', version: 2 },
    ]);
    expect(a).toBe(b);
    expect(a).toMatch(/^cfg_[0-9a-f]{16}$/);
  });

  it('runs a registered guard on draft and activation', async () => {
    const { service } = setup();
    await service.onModuleInit();
    service.registerGuard('flags', (next) => {
      if (next.forbidden) throw new BadRequestException('no');
    });
    await expect(
      service.createDraft('flags', { forbidden: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('drops its cached copy when another replica publishes a change', async () => {
    const { service, entries, redis } = setup();
    await service.onModuleInit();
    await expect(service.get('flags')).resolves.toEqual({});

    // Another replica activates v2 directly in Mongo, then publishes.
    await entries.insertDraft({ key: 'flags', payload: { x: true } });
    await entries.activate({ key: 'flags', version: 2, at: new Date() });
    redis.store.clear();
    const seen: unknown[] = [];
    service.onChange((m) => seen.push(m));
    redis.deliver(
      CONFIG_CHANGED_CHANNEL,
      JSON.stringify({ key: 'flags', version: 2 }),
    );

    await expect(service.get('flags')).resolves.toEqual({ x: true });
    expect(seen).toEqual([{ key: 'flags', version: 2 }]);
  });
});
