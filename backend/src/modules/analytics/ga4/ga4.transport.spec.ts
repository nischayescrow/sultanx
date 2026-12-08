import { Logger } from '@nestjs/common';
import { DevicePlatform } from '@/modules/user/schemas/user.schema';
import { validate } from '@/config/env/env.validation';
import { ServerAnalyticsService } from '../server-analytics.service';
import type { AnalyticsIdentity } from '../analytics-identity.service';
import type { ServerAnalyticsEvent } from '../types/analytics-event.types';
import { readAnalyticsSinkConfig, type AnalyticsSinkConfig } from './ga4-config';
import {
  GA4_BATCH,
  GA4_MAX_ATTEMPTS,
  GA4_MP_URL,
  GA4_QUEUE_MAX,
  Ga4Transport,
  type Ga4Http,
} from './ga4.transport';

// Made-up test values, not real credentials.
const ANDROID = { firebaseAppId: '1:111:android:aaa', apiSecret: 'TEST_SECRET_A' };
const IOS = { firebaseAppId: '1:111:ios:bbb', apiSecret: 'TEST_SECRET_I' };
const GA4: AnalyticsSinkConfig = {
  sink: 'ga4',
  streams: { [DevicePlatform.ANDROID]: ANDROID },
};
const NOW = new Date('2026-11-24T10:00:00.000Z');

const level = (userId: string, level = 2): ServerAnalyticsEvent => ({
  name: 'level_up',
  userId,
  params: { level, lxp_total: level * 100 },
});

interface Call {
  url: string;
  body: {
    app_instance_id: string;
    user_id: string;
    user_properties?: Record<string, { value: string }>;
    events: { name: string; params: object; timestamp_micros: number }[];
  };
}

const open: Ga4Transport[] = [];

function setup(
  opts: {
    cfg?: AnalyticsSinkConfig;
    ids?: Record<string, AnalyticsIdentity | null>;
    statuses?: (number | Error)[];
  } = {},
) {
  let now = NOW.getTime();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  const clock = { now: () => new Date(now) };
  const analytics = new ServerAnalyticsService(clock as never);
  const calls: Call[] = [];
  const statuses = [...(opts.statuses ?? [])];
  const http: Ga4Http = async (url, body) => {
    calls.push({ url, body: JSON.parse(body) as Call['body'] });
    const next = statuses.shift() ?? 204;
    if (next instanceof Error) throw next;
    return { status: next };
  };
  const ids = opts.ids ?? {
    u1: {
      appInstanceId: 'a'.repeat(32),
      platform: DevicePlatform.ANDROID,
      uaSource: 'creator_x',
      abGroup: null,
      isTestAccount: false,
    },
  };
  const identity = {
    lookup: jest.fn(async (u: string) => ids[u] ?? null),
  };
  const t = new Ga4Transport(
    analytics,
    identity as never,
    opts.cfg ?? GA4,
    http,
  );
  t.onModuleInit();
  open.push(t);
  return {
    t,
    analytics,
    calls,
    identity,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

let logs: string[];
beforeEach(() => {
  logs = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest
      .spyOn(Logger.prototype, level)
      .mockImplementation((m: unknown) => void logs.push(String(m)));
  }
});
afterEach(async () => {
  for (const t of open.splice(0)) {
    jest.spyOn(t, 'flush').mockResolvedValue();
    await t.onModuleDestroy();
  }
  jest.restoreAllMocks();
});

describe('analytics sink env (M25, Nischay Q8)', () => {
  const base = {
    PORT: '1',
    MONGODB_URI: 'x',
    REDIS_HOST: 'x',
    REDIS_PORT: '1',
    REDIS_USERNAME: 'x',
    REDIS_PASSWORD: 'x',
    CACHE_TTL: '1',
    GOOGLE_CLIENT_ID: 'x',
    GOOGLE_CLIENT_SECRET: 'x',
    ACCESS_TOKEN_SECRET: 'x',
    ACCESS_TOKEN_EXPIRES_IN: '1h',
    REFRESH_TOKEN_SECRET: 'x',
    REFRESH_TOKEN_EXPIRES_IN: '1h',
    FIREBASE_PROJECT_ID: 'x',
    FIREBASE_CLIENT_EMAIL: 'x',
    FIREBASE_PRIVATE_KEY: 'x',
    APPLE_CLIENT_ID: 'x',
    LEVEL_BASE_XP: '1',
    LEVEL_MUTIPLIER: '1',
    DEFAULT_LANGUAGE: 'en',
    THROTTLE_SHORT_TTL_MS: '1',
    THROTTLE_SHORT_LIMIT: '1',
    THROTTLE_TTL_MS: '1',
    THROTTLE_LIMIT: '1',
  };

  it('defaults to log; ga4 needs the Android pair (server does not start)', () => {
    expect(validate(base).ANALYTICS_SINK).toBe('log');
    expect(() => validate({ ...base, ANALYTICS_SINK: 'ga4' })).toThrow(
      /GA4_ANDROID_FIREBASE_APP_ID/,
    );
    expect(
      validate({
        ...base,
        ANALYTICS_SINK: 'ga4',
        GA4_ANDROID_FIREBASE_APP_ID: ANDROID.firebaseAppId,
        GA4_ANDROID_API_SECRET: ANDROID.apiSecret,
      }).ANALYTICS_SINK,
    ).toBe('ga4');
    expect(() =>
      validate({ ...base, GA4_IOS_FIREBASE_APP_ID: IOS.firebaseAppId }),
    ).toThrow(/GA4_IOS_API_SECRET/);
    expect(() => validate({ ...base, ANALYTICS_SINK: 'bigquery' })).toThrow();
  });

  it('reads one stream per platform; fails closed to log', () => {
    expect(readAnalyticsSinkConfig({})).toEqual({ sink: 'log', streams: {} });
    expect(readAnalyticsSinkConfig({ ANALYTICS_SINK: 'ga4' })).toEqual({
      sink: 'log',
      streams: {},
    });
    expect(
      readAnalyticsSinkConfig({
        ANALYTICS_SINK: 'ga4',
        GA4_ANDROID_FIREBASE_APP_ID: ANDROID.firebaseAppId,
        GA4_ANDROID_API_SECRET: ANDROID.apiSecret,
      }),
    ).toEqual(GA4);
    expect(
      readAnalyticsSinkConfig({
        ANALYTICS_SINK: 'ga4',
        GA4_ANDROID_FIREBASE_APP_ID: ANDROID.firebaseAppId,
        GA4_ANDROID_API_SECRET: ANDROID.apiSecret,
        GA4_IOS_FIREBASE_APP_ID: IOS.firebaseAppId,
        GA4_IOS_API_SECRET: IOS.apiSecret,
      }).streams[DevicePlatform.IOS],
    ).toEqual(IOS);
  });
});

describe('GA4 Measurement Protocol transport (M25)', () => {
  it('log sink: nothing queued or sent; the [analytics] log line stays', async () => {
    const { t, analytics, calls } = setup({
      cfg: { sink: 'log', streams: {} },
    });
    analytics.emit(level('u1'));
    await t.flush();
    expect(calls).toEqual([]);
    expect(t.stats().queued).toBe(0);
    expect(logs.some((l) => l.startsWith('[analytics] {"name":"level_up"'))).toBe(
      true,
    );
  });

  it('emit never waits on GA4: it only queues', async () => {
    const { t, analytics, calls } = setup();
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    (t as unknown as { http: Ga4Http }).http = async (url, body) => {
      calls.push({ url, body: JSON.parse(body) as Call['body'] });
      await slow;
      return { status: 204 };
    };
    const t0 = process.hrtime.bigint();
    analytics.emit(level('u1'));
    expect(Number(process.hrtime.bigint() - t0) / 1e6).toBeLessThan(50);
    expect(t.stats().queued).toBe(1);
    const flushing = t.flush();
    release();
    await flushing;
    expect(t.stats().sent).toBe(1);
    await t.onModuleDestroy();
  });

  it('sends one MP body per Captain: instance ID, user id, ua_source, UTC micros', async () => {
    const { t, analytics, calls } = setup();
    analytics.emit(level('u1', 2));
    analytics.emit(level('u1', 3));
    await t.flush();
    expect(calls).toHaveLength(1);
    const { url, body } = calls[0];
    expect(url).toBe(
      `${GA4_MP_URL}?firebase_app_id=${encodeURIComponent(ANDROID.firebaseAppId)}&api_secret=${ANDROID.apiSecret}`,
    );
    expect(body).toEqual({
      app_instance_id: 'a'.repeat(32),
      user_id: 'u1',
      user_properties: {
        ua_source: { value: 'creator_x' },
        is_test_account: { value: 'false' },
      },
      events: [
        {
          name: 'level_up',
          params: { level: 2, lxp_total: 200 },
          timestamp_micros: NOW.getTime() * 1000,
        },
        {
          name: 'level_up',
          params: { level: 3, lxp_total: 300 },
          timestamp_micros: NOW.getTime() * 1000,
        },
      ],
    });
    expect(t.stats()).toMatchObject({ sent: 2, queued: 0 });
  });

  it(`batches ≤ ${GA4_BATCH} events per request`, async () => {
    const { t, analytics, calls } = setup();
    for (let i = 0; i < 60; i++) analytics.emit(level('u1', i));
    await t.flush();
    await t.flush();
    expect(calls.map((c) => c.body.events.length)).toEqual([25, 25, 10]);
    expect(t.stats().sent).toBe(60);
  });

  it('no instance ID yet: log only, counted (Nischay Q9); iOS without a stream: log only', async () => {
    const { t, analytics, calls } = setup({
      ids: {
        ios: {
          appInstanceId: 'b'.repeat(32),
          platform: DevicePlatform.IOS,
          uaSource: null,
          abGroup: null,
          isTestAccount: false,
        },
      },
    });
    analytics.emit(level('nobody'));
    analytics.emit(level('nobody'));
    analytics.emit(level('ios'));
    await t.flush();
    expect(calls).toEqual([]);
    expect(t.stats()).toMatchObject({ noInstanceId: 2, noStream: 1, sent: 0 });
  });

  it('iOS players use the iOS stream when it is set', async () => {
    const { t, analytics, calls } = setup({
      cfg: {
        sink: 'ga4',
        streams: {
          [DevicePlatform.ANDROID]: ANDROID,
          [DevicePlatform.IOS]: IOS,
        },
      },
      ids: {
        ios: {
          appInstanceId: 'b'.repeat(32),
          platform: DevicePlatform.IOS,
          uaSource: null,
          abGroup: null,
          isTestAccount: false,
        },
      },
    });
    analytics.emit(level('ios'));
    await t.flush();
    expect(calls[0].url).toContain(encodeURIComponent(IOS.firebaseAppId));
    expect(calls[0].body.user_properties).toEqual({
      is_test_account: { value: 'false' },
    });
  });

  it('retries 5xx / 429 / network errors with backoff, then gives up', async () => {
    const { t, analytics, calls, advance } = setup({
      statuses: [503, new Error('boom'), 429],
    });
    analytics.emit(level('u1'));
    await t.flush(); // 503
    await t.flush(); // waiting (backoff 2 s): nothing sent
    expect(calls).toHaveLength(1);
    advance(2_000);
    await t.flush(); // network error
    advance(8_000);
    await t.flush(); // 429 → third attempt failed
    expect(calls).toHaveLength(GA4_MAX_ATTEMPTS);
    expect(t.stats()).toMatchObject({ queued: 0, failed: 1, sent: 0 });
  });

  it('a 4xx answer drops the batch (no retry)', async () => {
    const { t, analytics, calls } = setup({ statuses: [400] });
    analytics.emit(level('u1'));
    await t.flush();
    await t.flush();
    expect(calls).toHaveLength(1);
    expect(t.stats()).toMatchObject({ failed: 1, queued: 0 });
  });

  it('the queue is bounded: the oldest events are dropped and counted', () => {
    const { t, analytics } = setup();
    jest.spyOn(t, 'flush').mockResolvedValue();
    for (let i = 0; i < GA4_QUEUE_MAX + 7; i++) analytics.emit(level('u1'));
    expect(t.stats()).toMatchObject({
      queued: GA4_QUEUE_MAX,
      droppedQueueFull: 7,
    });
  });

  it('events older than 72 h are not sent', async () => {
    const { t, analytics, calls, advance } = setup({ statuses: [503] });
    analytics.emit(level('u1'));
    await t.flush();
    advance(73 * 3_600_000);
    await t.flush();
    expect(calls).toHaveLength(1);
    expect(t.stats()).toMatchObject({ expired: 1, queued: 0 });
  });

  it('never logs the API secret', async () => {
    const { t, analytics } = setup({
      statuses: [new Error(`fetch failed ${ANDROID.apiSecret}`), 400],
    });
    analytics.emit(level('u1'));
    await t.flush();
    expect(logs.some((l) => l.startsWith('GA4 request failed'))).toBe(true);
    expect(logs.join(' ')).not.toContain(ANDROID.apiSecret);
  });

  it('user properties: ab_group (EV-039) and is_test_account (Analytics #34)', async () => {
    const { t, analytics, calls } = setup({
      ids: {
        qa: {
          appInstanceId: 'c'.repeat(32),
          platform: DevicePlatform.ANDROID,
          uaSource: 'organic',
          abGroup: 'EX-031:B,EX-036:A',
          isTestAccount: true,
        },
      },
    });
    analytics.emit(level('qa'));
    await t.flush();
    expect(calls[0].body.user_properties).toEqual({
      ua_source: { value: 'organic' },
      ab_group: { value: 'EX-031:B,EX-036:A' },
      is_test_account: { value: 'true' },
    });
  });

  it('EV-025 social_event sets crew_member (true on create / join, false on leave / kick / disband; last wins)', async () => {
    const social = (
      action: 'crew_create' | 'crew_join' | 'crew_kick' | 'crew_leave' | 'crew_disband',
    ): ServerAnalyticsEvent => ({
      name: 'social_event',
      userId: 'u1',
      params: { action, crew_id: 'c1', source: 'player' },
    });
    const { t, analytics, calls } = setup();
    analytics.emit(social('crew_join'));
    analytics.emit(social('crew_kick')); // kicked while offline: still sent
    await t.flush();
    expect(calls[0].body.user_properties).toEqual({
      ua_source: { value: 'creator_x' },
      is_test_account: { value: 'false' },
      crew_member: { value: 'false' },
    });
    analytics.emit(social('crew_create'));
    await t.flush();
    expect(calls[1].body.user_properties?.crew_member).toEqual({ value: 'true' });
    for (const a of ['crew_leave', 'crew_disband'] as const) {
      analytics.emit(social('crew_join'));
      analytics.emit(social(a));
    }
    analytics.emit(level('u1'));
    await t.flush();
    expect(calls[2].body.user_properties?.crew_member).toEqual({ value: 'false' });
    analytics.emit(level('u1'));
    await t.flush();
    expect(calls[3].body.user_properties?.crew_member).toBeUndefined();
  });

  it('account purge drops queued and later events (Nischay Q4)', async () => {
    const { t, analytics, calls } = setup();
    analytics.emit(level('u1', 1));
    analytics.emit(level('u1', 2));
    expect(t.dropUser('u1')).toBe(2);
    analytics.emit(level('u1', 3));
    await t.flush();
    expect(calls).toEqual([]);
    expect(t.stats()).toMatchObject({ queued: 0, droppedPurged: 3, sent: 0 });
  });

  it('EV-025 account deletion: its crew events go out before the purge drops the rest (Ashish FINAL 2026-12-08)', async () => {
    const crew = (
      action: 'crew_leave' | 'crew_kick',
      source: 'admin' | 'account_deletion',
    ): ServerAnalyticsEvent => ({
      name: 'social_event',
      userId: 'u1',
      params: { action, crew_id: 'c1', source },
    });
    const { t, analytics, calls } = setup();
    analytics.emit(level('u1', 1));
    analytics.emit(crew('crew_kick', 'admin'));
    analytics.emit(crew('crew_leave', 'account_deletion'));
    expect(await t.sendDeletionEvents('u1')).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.events).toEqual([
      expect.objectContaining({
        name: 'social_event',
        params: expect.objectContaining({
          action: 'crew_leave',
          crew_id: 'c1',
          source: 'account_deletion',
        }),
      }),
    ]);
    expect(calls[0].body.user_properties?.crew_member).toEqual({ value: 'false' });
    // The rest of the queue still goes with the purge (Nischay Q4).
    expect(t.dropUser('u1')).toBe(2);
    await t.flush();
    expect(calls).toHaveLength(1);
    expect(t.stats()).toMatchObject({ queued: 0, sent: 1, droppedPurged: 2 });
    expect(await t.sendDeletionEvents('u1')).toBe(0);
  });
});
