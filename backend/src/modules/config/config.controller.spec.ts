import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ClockService } from '@/modules/clock/clock.service';
import { ClientConfigService } from '@/modules/client-config/client-config.service';
import { SCORING_CONSTANTS_V1 } from '@/modules/scoring/constants.v1';
import { RemoteConfigController } from './config.controller';
import { ClientConfigViewService } from './client-config-view.service';
import { RemoteConfigService } from './config.service';
import { AbService } from './ab.service';
import { AppStatusService } from './app-status.service';
import { CAR_GRAB_DEFAULTS } from './keys/club.schema';
import type { ClientConfigView } from './types/client-config-view.types';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';
import { popupItem } from './testing/popup.fixture';

describe('GET /config/client', () => {
  let app: NestFastifyApplication;
  let config: RemoteConfigService;
  const clientConfig = {
    findByVersion: jest.fn(async (build: number) => {
      if (build !== 42) throw new NotFoundException();
      return {
        data: {
          clientBuildVersion: 42,
          updateRequired: false,
          underMaintenance: {
            currentStatus: false,
            upcomingStatus: true,
            message: 'Maintenance at 02:00',
          },
        },
      };
    }),
  };

  beforeAll(async () => {
    const redis = fakeRedis();
    config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: async () => undefined } as never,
      new ClockService(),
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [RemoteConfigController],
      providers: [
        ClientConfigViewService,
        { provide: RemoteConfigService, useValue: config },
        { provide: ClientConfigService, useValue: clientConfig },
        { provide: AbService, useValue: {} },
        AppStatusService,
        ClockService,
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await config.onModuleInit();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves scoring, flags, build status and the fetch interval with an ETag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config/client?build=42&lang=ar',
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers.etag).toMatch(/^W\/".+"$/);
    const body = res.json<{
      data: Record<string, unknown> & { modes: unknown[] };
    }>();
    expect(body.data).toMatchObject({
      fetch_interval_s: 300,
      versions: {
        scoring: 1,
        flags: 1,
        lobby: 1,
        club_car_grab: 1,
        prosperity: 1,
        version_policy: 1,
        maintenance: 1,
      },
      client: {
        build: 42,
        update_required: false,
        update_recommended: false,
        under_maintenance: false,
        upcoming_maintenance: true,
        message: 'Maintenance at 02:00',
        msv: null,
        recommended: null,
        latest: null,
        store_urls: { android: null, ios: null },
      },
      maintenance: {
        phase: 'none',
        kind: null,
        id: null,
        start_at: null,
        eta: null,
        message: null,
        warning_s: 300,
      },
      club: { room_size: 8, challenge_s: 60, roam_s: 120, room_min: 60 },
      car_grab: CAR_GRAB_DEFAULTS,
      prosperity: { index: 1, next: null },
      flags: {},
      scoring: SCORING_CONSTANTS_V1,
    });
    expect(body.data.modes).toContainEqual({
      code: 'drift_duel',
      state: 'available',
      auto: true,
      custom: true,
      solo: false,
      ranked: true,
      message: null,
      opens_at: null,
    });
    expect(body.data.modes).toContainEqual(
      expect.objectContaining({ code: 'royal_chase', state: 'locked' }),
    );
    expect(clientConfig.findByVersion).toHaveBeenCalledWith(42, '', 'ar');
  });

  it('publishes the season list and the economy keys (B8, M03)', async () => {
    const res = await app.inject({ method: 'GET', url: '/config/client' });
    const { data } = res.json<{ data: ClientConfigView }>();
    expect(data.versions).toMatchObject({ season_calendar: 1, economy: 1 });
    expect(data.seasons.list).toEqual([
      {
        id: 1,
        start: '2027-01',
        months: 1,
        passes: 1,
        starts_at: '2026-12-31T21:00:00.000Z',
        ends_at: '2027-01-31T21:00:00.000Z',
      },
      {
        id: 2,
        start: '2027-02',
        months: 2,
        passes: 2,
        name: { en: 'Ramadan season', ar: null },
        starts_at: '2027-01-31T21:00:00.000Z',
        ends_at: '2027-03-31T21:00:00.000Z',
      },
      {
        id: 3,
        start: '2027-04',
        months: 2,
        passes: 2,
        starts_at: '2027-03-31T21:00:00.000Z',
        ends_at: '2027-05-31T21:00:00.000Z',
      },
    ]);
    expect(Number.isInteger(data.seasons.current_season_id)).toBe(true);
    expect(data.economy).toEqual({
      level_up_rc: 50,
      base_pay_rc: 10,
      rc_daily_alert: 360,
      regular_rc_per_day: 320,
      ach_tier_rc: 100,
      rank_promotion_rc: 200,
      mission_rc_table: {
        daily: { easy: 15, medium: 20, hard: 35 },
        weekly: { easy: 35, medium: 55, hard: 80 },
      },
    });
  });

  it('answers 304 with no body when If-None-Match matches', async () => {
    const first = await app.inject({
      method: 'GET',
      url: '/config/client?build=42',
    });
    const etag = first.headers.etag as string;

    const second = await app.inject({
      method: 'GET',
      url: '/config/client?build=42',
      headers: { 'if-none-match': etag },
    });
    expect(second.statusCode).toBe(304);
    expect(second.body).toBe('');
  });

  it('changes the ETag after a config activation', async () => {
    const first = await app.inject({ method: 'GET', url: '/config/client' });
    await config.createDraft('flags', { garage_v2: true });
    await config.activate('flags', 2);

    const second = await app.inject({
      method: 'GET',
      url: '/config/client',
      headers: { 'if-none-match': first.headers.etag as string },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json<{ data: { flags: unknown } }>().data.flags).toEqual({
      garage_v2: true,
    });
  });

  it('returns client null when no build is sent', async () => {
    const res = await app.inject({ method: 'GET', url: '/config/client' });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: { client: unknown } }>().data.client).toBeNull();
  });

  it('evaluates the version policy for a build with no row (P8.2.3)', async () => {
    await config.createDraft('version_policy', {
      msv: 10,
      recommended: 12,
      latest: 12,
      store_urls: {
        android: 'https://play.google.com/store/apps/details?id=x',
        ios: null,
      },
      releases: [],
    });
    await config.activate('version_policy', 2);

    const get = async (build: number) =>
      (
        await app.inject({
          method: 'GET',
          url: `/config/client?build=${build}`,
        })
      ).json<{ data: { client: Record<string, unknown> } }>().data.client;

    expect(await get(7)).toMatchObject({
      build: 7,
      update_required: true,
      update_recommended: false,
      msv: 10,
      store_urls: {
        android: 'https://play.google.com/store/apps/details?id=x',
        ios: null,
      },
    });
    expect(await get(11)).toMatchObject({
      update_required: false,
      update_recommended: true,
    });
    expect(await get(12)).toMatchObject({
      update_required: false,
      update_recommended: false,
    });
  });

  it('serves a scheduled window in the requested language', async () => {
    const start = new Date(Date.now() + 3_600_000).toISOString();
    await config.createDraft('maintenance', {
      scheduled: {
        id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
        start_at: start,
        eta: null,
        message: { en: 'Back soon', ar: 'نعود قريبا' },
      },
      emergency: null,
    });
    await config.activate('maintenance', 2);

    const res = await app.inject({
      method: 'GET',
      url: '/config/client?build=12&lang=ar',
    });
    const data = res.json<{
      data: { maintenance: unknown; client: Record<string, unknown> };
    }>().data;
    expect(data.maintenance).toMatchObject({
      phase: 'scheduled',
      kind: 'scheduled',
      start_at: start,
      message: 'نعود قريبا',
    });
    expect(data.client).toMatchObject({
      upcoming_maintenance: true,
      under_maintenance: false,
      message: 'نعود قريبا',
    });
  });

  it('serves live Lobby popups for the platform and build, priority first (M05)', async () => {
    const empty = await app.inject({ method: 'GET', url: '/config/client' });
    expect(empty.json<{ data: ClientConfigView }>().data.popups).toEqual({
      max_per_session: 1,
      items: [],
    });

    await config.createDraft('popups', {
      max_per_session: 1,
      items: [
        popupItem({ id: 'POP-001', priority: 2 }),
        popupItem({
          id: 'POP-002',
          priority: 1,
          target: { kind: 'battle_pass', ref: null },
          title: { en: 'Desert Crown', ar: 'التاج' },
        }),
        popupItem({ id: 'POP-003', enabled: false }),
        popupItem({ id: 'POP-004', platforms: ['ios'] }),
        popupItem({ id: 'POP-005', min_build: 50 }),
        popupItem({
          id: 'POP-006',
          window: {
            from: '2098-01-01T00:00:00.000Z',
            to: '2099-01-01T00:00:00.000Z',
          },
        }),
      ],
    });
    const { version } = await config.getActive('popups');
    await config.activate('popups', version + 1);

    const android = await app.inject({
      method: 'GET',
      url: '/config/client?build=42&platform=android&lang=ar',
    });
    const { popups } = android.json<{ data: ClientConfigView }>().data;
    expect(popups.items.map((p) => p.id)).toEqual(['POP-002', 'POP-001']);
    expect(popups.items[0]).toEqual({
      id: 'POP-002',
      target: { kind: 'battle_pass', ref: null },
      title: 'التاج',
      body: 'The weekend event is live.',
      cta: 'Open event',
      art: null,
      priority: 1,
      per_session: 1,
      cooldown_h: 24,
      per_day: null,
      per_window: null,
      ends_at: '2099-01-01T00:00:00.000Z',
    });

    const ios = await app.inject({
      method: 'GET',
      url: '/config/client?build=60&platform=ios',
    });
    expect(
      ios.json<{ data: ClientConfigView }>().data.popups.items.map((p) => p.id),
    ).toEqual(['POP-002', 'POP-004', 'POP-005', 'POP-001']);

    // No build sent: a popup with a minimum build is not served.
    const noBuild = await app.inject({ method: 'GET', url: '/config/client' });
    expect(
      noBuild
        .json<{ data: ClientConfigView }>()
        .data.popups.items.map((p) => p.id),
    ).not.toContain('POP-005');
  });

  it('serves only the Lobby background key: a live schedule overrides the manual one, which returns after it (BF42, Lobby Config #33–35)', async () => {
    const get = () => app.inject({ method: 'GET', url: '/config/client' });
    const view = async () =>
      (await get()).json<{ data: ClientConfigView }>().data;

    const before = await view();
    expect(before.lobby_bg_key).toBe('lobby_bg_desert_plaza');
    expect(before.versions.lobby_background).toBeGreaterThanOrEqual(1);
    // the client never sees the schedules (final spec 2026-12-09)
    expect(JSON.stringify(before)).not.toContain('schedules');
    const etagBefore = (await get()).headers.etag;

    const now = Date.now();
    const end = new Date(now + 2_000).toISOString();
    const draft = await config.createDraft('lobby_background', {
      manual_key: 'lobby_bg_desert_road',
      schedules: [
        {
          id: 'live',
          key: 'lobby_bg_night_falcon',
          start_at: new Date(now - 60_000).toISOString(),
          end_at: end,
        },
      ],
    });
    await config.activate('lobby_background', draft.version);
    const during = await view();
    expect(during.lobby_bg_key).toBe('lobby_bg_night_falcon');
    expect(during.versions.lobby_background).toBe(draft.version);
    expect((await get()).headers.etag).not.toBe(etagBefore);

    // Overlapping schedules never reach the active config.
    await expect(
      config.createDraft('lobby_background', {
        manual_key: 'lobby_bg_desert_plaza',
        schedules: [
          {
            id: 'a',
            key: 'lobby_bg_desert_crown',
            start_at: '2099-01-01T00:00:00.000Z',
            end_at: '2099-02-01T00:00:00.000Z',
          },
          {
            id: 'b',
            key: 'lobby_bg_night_falcon',
            start_at: '2099-01-31T00:00:00.000Z',
            end_at: '2099-03-01T00:00:00.000Z',
          },
        ],
      }),
    ).rejects.toThrow();

    jest.useFakeTimers({
      now: Date.parse(end),
      doNotFake: ['nextTick', 'setImmediate'],
    });
    try {
      expect((await view()).lobby_bg_key).toBe('lobby_bg_desert_road');
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects an unknown platform', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config/client?platform=web',
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects unknown query fields', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config/client?foo=1',
    });
    expect(res.statusCode).toBe(400);
  });
});
