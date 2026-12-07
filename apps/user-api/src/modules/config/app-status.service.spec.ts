import { NotFoundException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import type { ClientConfigService } from '@/modules/client-config/client-config.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from './config.service';
import { AppStatusService } from './app-status.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

const ID = '01JAAAAAAAAAAAAAAAAAAAAAAA';

describe('AppStatusService (P8.2)', () => {
  let config: RemoteConfigService;
  let clock: ClockService;
  let rows: Map<number, unknown>;
  let service: AppStatusService;

  beforeEach(async () => {
    const redis = fakeRedis();
    clock = new ClockService();
    jest.spyOn(clock, 'now').mockReturnValue(new Date('2026-10-20T12:00:00Z'));
    config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: async () => undefined } as never,
      clock,
    );
    await config.onModuleInit();
    rows = new Map();
    const clientConfig = {
      findByVersion: jest.fn(async (build: number) => {
        const row = rows.get(build);
        if (!row) throw new NotFoundException();
        return { data: row };
      }),
    };
    service = new AppStatusService(
      config,
      clientConfig as unknown as ClientConfigService,
      clock,
    );
  });

  const set = async (
    key: 'version_policy' | 'maintenance',
    payload: unknown,
  ) => {
    const draft = await config.createDraft(key, payload);
    await config.activate(key, draft.version);
  };

  const row = (
    updateRequired: boolean,
    current: boolean,
    message = 'Row msg',
  ) => ({
    clientBuildVersion: 5,
    updateRequired,
    underMaintenance: {
      currentStatus: current,
      upcomingStatus: false,
      message,
    },
  });

  it('defaults: a build with no row is open, the socket keeps its 404', async () => {
    expect(await service.buildStatus(5, Language.ENGLISH)).toMatchObject({
      update_required: false,
      update_recommended: false,
      under_maintenance: false,
      message: '',
    });
    expect(await service.legacySocketStatus(5, Language.ENGLISH)).toBeNull();
  });

  it('a legacy row still blocks even when the policy does not', async () => {
    rows.set(5, row(true, false));
    expect(
      (await service.buildStatus(5, Language.ENGLISH)).update_required,
    ).toBe(true);
    expect(await service.legacySocketStatus(5, Language.ENGLISH)).toEqual({
      updateRequired: true,
      underMaintenance: false,
      message: 'Row msg',
    });
  });

  it('MSV above the build reaches the shipped client with no row (cutover, P8.2.9)', async () => {
    await set('version_policy', {
      msv: 6,
      recommended: null,
      latest: null,
      store_urls: { android: null, ios: null },
      releases: [],
    });
    expect(await service.legacySocketStatus(5, Language.ENGLISH)).toEqual({
      updateRequired: true,
      underMaintenance: false,
      message: '',
    });
  });

  it('active maintenance: under_maintenance with the localized message', async () => {
    await set('maintenance', {
      scheduled: null,
      emergency: {
        id: ID,
        started_at: '2026-10-20T11:00:00.000Z',
        eta: null,
        message: { en: 'Down', ar: 'متوقف' },
      },
    });
    expect(await service.buildStatus(5, Language.ARABIC)).toMatchObject({
      under_maintenance: true,
      upcoming_maintenance: false,
      message: 'متوقف',
    });
    expect(await service.legacySocketStatus(5, Language.ENGLISH)).toEqual({
      updateRequired: false,
      underMaintenance: true,
      message: 'Down',
    });
    expect(await service.maintenanceActive()).toBe(true);
  });

  it('a scheduled window is upcoming, not active, for the legacy socket', async () => {
    await set('maintenance', {
      scheduled: {
        id: ID,
        start_at: '2026-10-20T13:00:00.000Z',
        eta: null,
        message: { en: 'Soon', ar: 'قريبا' },
      },
      emergency: null,
    });
    expect(await service.buildStatus(5, Language.ENGLISH)).toMatchObject({
      upcoming_maintenance: true,
      under_maintenance: false,
      message: 'Soon',
    });
    expect(await service.legacySocketStatus(5, Language.ENGLISH)).toBeNull();
  });
});
