import { BadRequestException, ConflictException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import type { RedisService } from '@/modules/redis/redis.service';
import type { SocketService } from '@/modules/socket/socket.service';
import { MaintenanceService } from './maintenance.service';
import { MAINTENANCE_STATUS_EVENT } from './types/app-status.types';

const MSG = { en: 'Back soon', ar: 'نعود قريبا' };

/** Redis double for the once-only markers and locks. */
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

describe('MaintenanceService (P8.2.5–6, MV-R1–R4)', () => {
  let config: RemoteConfigService;
  let clock: ClockService;
  let socket: { broadcast: jest.Mock };
  let audit: { record: jest.Mock };
  let service: MaintenanceService;
  let now: Date;

  beforeEach(async () => {
    const redis = fakeRedis();
    clock = new ClockService();
    now = new Date('2026-10-20T20:00:00Z');
    jest.spyOn(clock, 'now').mockImplementation(() => now);
    audit = { record: jest.fn(async () => undefined) };
    config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      audit as never,
      clock,
    );
    await config.onModuleInit();
    socket = { broadcast: jest.fn() };
    service = new MaintenanceService(
      config,
      clock,
      lockRedis() as unknown as RedisService,
      socket as unknown as SocketService,
    );
  });

  const events = () =>
    socket.broadcast.mock.calls
      .filter(([name]) => name === MAINTENANCE_STATUS_EVENT)
      .map(([, p]) => (p as { event: string }).event);

  it('BF80: a window 3 h ahead shows no banner until 1 hour before; null / 30 days from an old admin build count as 1 hour', async () => {
    const state = await service.schedule(
      {
        start_at: '2026-10-20T23:00:00.000Z',
        message: MSG,
        banner_lead_s: null,
      },
      { actorId: 'admin-1', reason: 'patch 1.3' },
    );
    expect(state).toMatchObject({
      phase: 'none',
      kind: 'scheduled',
      banner_at: '2026-10-20T22:00:00.000Z',
    });
    // the plan push says phase 'none': the client shows nothing yet
    const plan = socket.broadcast.mock.calls.at(-1)?.[1] as { phase: string };
    expect(plan.phase).toBe('none');

    now = new Date('2026-10-20T21:59:00Z'); // 61 min before
    expect(await service.tick()).toBeNull();
    now = new Date('2026-10-20T22:01:00Z'); // 59 min before
    expect(await service.tick()).toBe('scheduled');
    expect(await service.tick()).toBeNull();
    expect((await service.state()).payload.banner_lead_s).toBe(3_600);

    await service.cancelSchedule({ actorId: 'admin-1', reason: 'again' });
    const again = await service.schedule(
      {
        start_at: '2026-10-21T23:00:00.000Z',
        message: MSG,
        banner_lead_s: 30 * 86_400,
      },
      { actorId: 'admin-1', reason: 'old admin build' },
    );
    expect(again.banner_at).toBe('2026-10-21T22:00:00.000Z');
  });

  it('schedule → banner now, warning at T−5 min once, start once', async () => {
    const state = await service.schedule(
      {
        start_at: '2026-10-20T21:00:00.000Z',
        eta: '2026-10-20T23:00:00.000Z',
        message: MSG,
      },
      { actorId: 'admin-1', reason: 'patch 1.2' },
    );
    expect(state).toMatchObject({ phase: 'scheduled', kind: 'scheduled' });
    expect(events()).toEqual(['scheduled']);

    now = new Date('2026-10-20T20:54:00Z');
    expect(await service.tick()).toBeNull();

    now = new Date('2026-10-20T20:55:30Z');
    expect(await service.tick()).toBe('warning');
    expect(await service.tick()).toBeNull();

    now = new Date('2026-10-20T21:00:05Z');
    expect(await service.tick()).toBe('started');
    expect(await service.tick()).toBeNull();
    expect(events()).toEqual(['scheduled', 'warning', 'started']);

    const started = socket.broadcast.mock.calls.at(-1)?.[1] as Record<
      string,
      unknown
    >;
    expect(started).toMatchObject({
      phase: 'active',
      start_at: '2026-10-20T21:00:00.000Z',
      eta: '2026-10-20T23:00:00.000Z',
      message: MSG,
      warning_s: 300,
    });
    // A scheduled start is not pushed to the shipped client (its race is not cut).
    expect(
      socket.broadcast.mock.calls.some(
        ([name]) => name === 'undermaintainance:status',
      ),
    ).toBe(false);
  });

  it('each change is an audited config version with who and why (MV-R14)', async () => {
    await service.schedule(
      { start_at: '2026-10-20T21:00:00.000Z', message: MSG },
      { actorId: 'admin-1', reason: 'patch 1.2' },
    );
    expect(
      (await config.getActive('maintenance', { fresh: true })).version,
    ).toBe(2);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: 'config:maintenance',
        reason: 'patch 1.2',
      }),
      { actorId: 'admin-1' },
    );
  });

  it('rejects a start in the past; cancel works only before the start', async () => {
    await expect(
      service.schedule(
        { start_at: '2026-10-20T19:00:00.000Z', message: MSG },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await service.schedule(
      { start_at: '2026-10-20T21:00:00.000Z', message: MSG },
      {},
    );
    const cancelled = await service.cancelSchedule({});
    expect(cancelled.phase).toBe('none');
    expect(events()).toEqual(['scheduled', 'cancelled']);

    await service.schedule(
      { start_at: '2026-10-20T21:00:00.000Z', message: MSG },
      {},
    );
    now = new Date('2026-10-20T21:30:00Z');
    await expect(service.cancelSchedule({})).rejects.toBeInstanceOf(
      ConflictException,
    );
    const ended = await service.end({});
    expect(ended.phase).toBe('none');
  });

  it('emergency: immediate, no warning, legacy clients told; end restores', async () => {
    const state = await service.emergency(
      { message: MSG, eta: null },
      { actorId: 'a' },
    );
    expect(state).toMatchObject({ phase: 'active', kind: 'emergency' });
    expect(events()).toEqual(['emergency']);
    expect(socket.broadcast).toHaveBeenCalledWith(
      'undermaintainance:status',
      JSON.stringify({
        updateRequired: false,
        underMaintenance: true,
        message: 'Back soon',
      }),
    );
    expect(await service.tick()).toBeNull();

    const ended = await service.end({ actorId: 'a' });
    expect(ended.phase).toBe('none');
    expect(events()).toEqual(['emergency', 'ended']);
    expect(socket.broadcast).toHaveBeenLastCalledWith(
      'undermaintainance:status',
      JSON.stringify({
        updateRequired: false,
        underMaintenance: false,
        message: '',
      }),
    );
  });

  it('BF34b #6: emergency stores the ADM-08b category; it is not in the client state', async () => {
    const state = await service.emergency(
      { message: MSG, eta: null, category: 'exploit' },
      { actorId: 'a' },
    );
    expect((await config.get('maintenance')).emergency?.category).toBe(
      'exploit',
    );
    expect(JSON.stringify(state)).not.toContain('exploit');
    // An update without a category keeps the stored one.
    await service.emergency({ message: MSG, eta: null }, { actorId: 'a' });
    expect((await config.get('maintenance')).emergency?.category).toBe(
      'exploit',
    );
  });

  it('ADM-08b: emergency keeps who started it; later edits keep the starter', async () => {
    const state = await service.emergency(
      { message: MSG, eta: null, category: 'security' },
      { actorId: 'staff-1' },
    );
    expect((await config.get('maintenance')).emergency?.started_by).toBe(
      'staff-1',
    );
    expect(JSON.stringify(state)).not.toContain('staff-1');
    await service.emergency(
      { message: MSG, eta: null },
      { actorId: 'staff-2' },
    );
    expect((await config.get('maintenance')).emergency?.started_by).toBe(
      'staff-1',
    );
  });

  it('end with nothing running is a 409', async () => {
    await expect(service.end({})).rejects.toBeInstanceOf(ConflictException);
  });
});
