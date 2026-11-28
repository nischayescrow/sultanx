/**
 * BF17 NT-001 / NT-002 local notifications on the full AppModule (Mongo +
 * Redis from .env):
 * - GET /v1/notif/local/plan: entry shape, NT-001 at 20:00 local (EX-031
 *   arm A), the global holdout gets hidden entries (no copy);
 * - POST /v1/notif/local/report: `scheduled` NT-001 → EX-031 exposure once;
 *   `fired` → one send_log row per Captain + NT + day (a repeat is a no-op),
 *   NT-001 on an RC day → EX-032 exposure once, off an RC day the Fallback
 *   copy and no exposure; the holdout is logged suppressed, without copy;
 *   bad bodies 400, no token 401.
 *
 * The `ab` registry is injected in-process (spy on getActive, like BF14):
 * nothing is written to the shared dev `ab` config. Rows written for this
 * file's Captains are removed in teardown.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf17 --testPathIgnorePatterns=prod-live-api
 */
process.env.NOTIF_SCHEDULER = 'off';

import { Types } from 'mongoose';
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { AbService, assignUser } from '../src/modules/config/ab.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import type { AbConfig } from '../src/modules/config/keys/ab.schema';

const AB_VERSION = 9_017;
const arms = () => [
  { id: 'A', control: true, weight_bp: 5_000, params: {} },
  { id: 'B', control: false, weight_bp: 5_000, params: {} },
];
const AB: AbConfig = {
  experiments: [
    {
      exp_id: 'EX-031',
      name: 'NT-001 time (e2e)',
      layer: 'LY-05',
      unit: 'user',
      state: 'running',
      risk_tier: 'low',
      traffic_bp: 10_000,
      variants: arms(),
    },
    {
      exp_id: 'EX-032',
      name: 'NT-001 copy (e2e)',
      layer: 'LY-05',
      unit: 'user',
      state: 'running',
      risk_tier: 'low',
      traffic_bp: 10_000,
      variants: arms(),
    },
  ],
};

const DAY = 86_400_000;

type Entry = {
  id: string;
  nt: string;
  day_key: string;
  fire_at: string;
  expires_at: string;
  category: string;
  variant: string;
  title: string;
  body: string;
  deeplink: string;
  show: boolean;
  rc_day: boolean;
};

describe('BF17 local notifications NT-001 / NT-002 (e2e)', () => {
  let h: E2eHarness;
  let ab: AbService;
  let timeA: GuestSession; // EX-031 arm A (20:00 local)
  let copyB: GuestSession; // EX-032 arm B ("Week progress")
  let gh: GuestSession; // global holdout (spied)
  const guests: GuestSession[] = [];
  const spies: jest.SpyInstance[] = [];
  let rcDays = new Set<number>();
  let killSwitchOn = true;

  const as = (s: GuestSession) => h.authHeader(s.accessToken);
  const oid = (id: string) => new Types.ObjectId(id);
  const plan = (s: GuestSession) =>
    request(h.server).get('/v1/notif/local/plan').set(as(s));
  const report = (s: GuestSession, body: unknown) =>
    request(h.server).post('/v1/notif/local/report').set(as(s)).send(body);
  const exposures = async (s: GuestSession, expId: string) =>
    (
      (
        await h.connection
          .collection('analytics_users')
          .findOne({ userId: oid(s.mongoId) })
      )?.exposures ?? []
    ).filter((e: { expId: string }) => e.expId === expId);
  const logs = (s: GuestSession, nt: string, dayKey: string) =>
    h.connection
      .collection('notif_send_log')
      .find({ userId: oid(s.mongoId), nt, triggerRef: dayKey })
      .toArray();

  /** Weekday 1 (Monday) … 7 of a UTC day key (the server's calendar day). */
  const weekday = (key: string) =>
    ((new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  /** A past day (1–6 days ago) that is (or is not) an RC day, fired at 17:00Z. */
  function pastDay(rc: boolean): { day_key: string; fired_at: string } {
    for (let back = 1; back <= 6; back++) {
      const d = new Date(Date.now() - back * DAY);
      const key = d.toISOString().slice(0, 10);
      if (rcDays.has(weekday(key)) === rc)
        return { day_key: key, fired_at: `${key}T17:00:00.000Z` };
    }
    throw new Error(`no ${rc ? 'RC' : 'non-RC'} day in the last 6 days`);
  }
  const localHour = (iso: string, zone: string) =>
    Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(iso)),
    );

  beforeAll(async () => {
    h = await createE2eHarness();
    const config = h.app.get(RemoteConfigService);
    ab = h.app.get(AbService);
    const notif = await config.get('notif');
    killSwitchOn = notif.global_enabled && notif.categories.economy;
    const daily = await config.get('daily_reward');
    rcDays = new Set(
      Object.entries(daily.days as Record<string, { rc: number }>)
        .filter(([, d]) => d.rc > 0)
        .map(([k]) => Number(k.replace('day', ''))),
    );

    const realActive = config.getActive.bind(config);
    spies.push(
      jest
        .spyOn(config, 'getActive')
        .mockImplementation(((k: string, o?: object) =>
          k === 'ab'
            ? Promise.resolve({ key: 'ab', version: AB_VERSION, payload: AB })
            : realActive(k as never, o as never)) as never),
    );

    const softLaunch = ab.softLaunch();
    const armOf = (s: GuestSession, exp: string) =>
      assignUser(AB, AB_VERSION, s.mongoId, { softLaunch }).experiments[exp]
        ?.variant ?? null;
    for (let i = 0; i < 24 && !(timeA && copyB && gh); i++) {
      const s = await h.auth(`bf17-${i}`);
      if (!timeA && armOf(s, 'EX-031') === 'A') timeA = s;
      else if (!copyB && armOf(s, 'EX-032') === 'B') copyB = s;
      else if (!gh) gh = s;
      else continue;
      guests.push(s);
    }
    expect(timeA && copyB && gh).toBeTruthy();
    const realExp = ab.experimentFor.bind(ab);
    const realHold = ab.holdoutFor.bind(ab);
    spies.push(
      jest
        .spyOn(ab, 'experimentFor')
        .mockImplementation((u: string, e: string) =>
          u === gh.mongoId ? Promise.resolve(null) : realExp(u, e),
        ),
      jest
        .spyOn(ab, 'holdoutFor')
        .mockImplementation((u: string, e: string) =>
          u === gh.mongoId ? Promise.resolve(true) : realHold(u, e),
        ),
    );
  }, 300_000);

  afterAll(async () => {
    try {
      for (const s of spies) s.mockRestore();
      const users = guests.map((s) => oid(s.mongoId));
      await h.connection
        .collection('notif_send_log')
        .deleteMany({ userId: { $in: users } });
      await h.connection
        .collection('analytics_users')
        .deleteMany({ userId: { $in: users } });
    } finally {
      await closeHarness(h);
    }
  }, 180_000);

  it('no token: 401 on both routes', async () => {
    expect((await request(h.server).get('/v1/notif/local/plan')).status).toBe(
      401,
    );
    expect(
      (await request(h.server).post('/v1/notif/local/report').send({})).status,
    ).toBe(401);
  });

  it('plan: entry shape; NT-001 at 20:00 local in EX-031 arm A', async () => {
    const res = await plan(timeA);
    expect(res.status).toBe(200);
    const { server_time, zone, entries } = res.body.data as {
      server_time: string;
      zone: string;
      entries: Entry[];
    };
    expect(Math.abs(new Date(server_time).getTime() - Date.now())).toBeLessThan(
      60_000,
    );
    expect(zone).toBe('Asia/Riyadh'); // no device registered: the fallback zone
    for (const e of entries) {
      expect(e.id).toBe(`${e.nt}:${e.day_key}`);
      expect(['NT-001', 'NT-002']).toContain(e.nt);
      expect(new Date(e.fire_at).getTime()).toBeGreaterThan(
        Date.now() - 60_000,
      );
      expect(new Date(e.fire_at).getTime()).toBeLessThan(
        new Date(e.expires_at).getTime(),
      );
      expect(e.deeplink).toMatch(/^sultanx:\/\//);
      expect(e.show).toBe(true);
      expect(e.title.length).toBeGreaterThan(0);
    }
    const nt001 = entries.filter((e) => e.nt === 'NT-001');
    if (!killSwitchOn) {
      expect(nt001).toHaveLength(0);
      return;
    }
    expect(nt001.length).toBeGreaterThan(0);
    for (const e of nt001) {
      expect(localHour(e.fire_at, zone)).toBe(20);
      expect(e.category).toBe('economy');
      expect(e.deeplink).toBe('sultanx://home/daily_bonus');
      expect(e.variant).toEqual(
        e.rc_day ? expect.stringMatching(/^[AB]$/) : 'C',
      );
    }
  }, 60_000);

  it('plan: the global holdout gets hidden entries without copy', async () => {
    const res = await plan(gh);
    expect(res.status).toBe(200);
    const nt001 = (res.body.data.entries as Entry[]).filter(
      (e) => e.nt === 'NT-001',
    );
    if (!killSwitchOn) return;
    expect(nt001.length).toBeGreaterThan(0);
    for (const e of nt001) {
      expect(e).toMatchObject({ show: false, title: '', body: '' });
    }
  }, 60_000);

  it('report scheduled NT-001: EX-031 exposure once', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const body = {
      scheduled: [
        { nt: 'NT-001', day_key: today },
        { nt: 'NT-002', day_key: today },
      ],
    };
    const first = await report(timeA, body);
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ scheduled: 1, fired: 0 });
    expect((await report(timeA, body)).status).toBe(200);
    expect(await exposures(timeA, 'EX-031')).toEqual([
      expect.objectContaining({ expId: 'EX-031', variant: 'A' }),
    ]);
    expect(await exposures(timeA, 'EX-032')).toHaveLength(0);
  }, 60_000);

  it('report fired NT-001 on an RC day: one send_log row, EX-032 exposure once; repeat is a no-op', async () => {
    const day = pastDay(true);
    const fired = [
      { nt: 'NT-001', ...day, title: 'Week progress', body: 'e2e body' },
    ];
    const first = await report(copyB, { fired });
    expect(first.status).toBe(200);
    expect(first.body.data.fired).toBe(1);
    const again = await report(copyB, { fired });
    expect(again.body.data.fired).toBe(0);
    const rows = await logs(copyB, 'NT-001', day.day_key);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      variant: 'B',
      outcome: 'sent',
      title: 'Week progress',
      category: 'economy',
    });
    expect(await exposures(copyB, 'EX-032')).toEqual([
      expect.objectContaining({ expId: 'EX-032', variant: 'B' }),
    ]);
  }, 60_000);

  it('report fired NT-001 off an RC day: Fallback copy, no EX-032 exposure', async () => {
    const day = pastDay(false);
    const res = await report(timeA, {
      fired: [{ nt: 'NT-001', ...day, title: 'Daily Reward', body: 'e2e' }],
    });
    expect(res.status).toBe(200);
    const rows = await logs(timeA, 'NT-001', day.day_key);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ variant: 'C', outcome: 'sent' });
    expect(await exposures(timeA, 'EX-032')).toHaveLength(0);
  }, 60_000);

  it('holdout: fired is logged suppressed without copy, exposed as holdout', async () => {
    const day = pastDay(true);
    const res = await report(gh, {
      scheduled: [{ nt: 'NT-001', day_key: day.day_key }],
      fired: [{ nt: 'NT-001', ...day, title: 'should not be kept' }],
    });
    expect(res.status).toBe(200);
    const rows = await logs(gh, 'NT-001', day.day_key);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      variant: 'holdout',
      outcome: 'suppressed',
      suppressReason: 'holdout',
      title: null,
    });
    expect(await exposures(gh, 'EX-031')).toEqual([
      expect.objectContaining({ variant: 'holdout' }),
    ]);
    expect(await exposures(gh, 'EX-032')).toEqual([
      expect.objectContaining({ variant: 'holdout' }),
    ]);
  }, 60_000);

  it('report: a future or too old fire time is ignored; bad bodies 400', async () => {
    const future = new Date(Date.now() + DAY);
    const old = new Date(Date.now() - 10 * DAY);
    const res = await report(timeA, {
      fired: [
        {
          nt: 'NT-002',
          day_key: future.toISOString().slice(0, 10),
          fired_at: future.toISOString(),
        },
        {
          nt: 'NT-002',
          day_key: old.toISOString().slice(0, 10),
          fired_at: old.toISOString(),
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.fired).toBe(0);
    expect(
      (
        await report(timeA, {
          scheduled: [{ nt: 'NT-010', day_key: '2026-11-27' }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await report(timeA, {
          fired: [{ nt: 'NT-001', day_key: '27-11-2026', fired_at: 'x' }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await report(timeA, {
          scheduled: Array.from({ length: 21 }, () => ({
            nt: 'NT-001',
            day_key: '2026-11-27',
          })),
        })
      ).status,
    ).toBe(400);
  }, 60_000);
});
