/**
 * Daily Reward weekly calendar (P5.7, T27, MF4) against the development Mongo:
 * - a Monday claim writes one 150 RC ledger row (source daily_bonus, ×
 *   Prosperity); a repeat claim is 400 DAILY_REWARD_LOCKED (once per day);
 * - the Tuesday 2× LXP boost ends 2 h after its claim; Saturday is the
 *   boost only (one reward per day, GDD 2026-10-24);
 * - Day 5 records the week's drop-car rental and grants it (M17 rental system);
 * - LOB-03 states; a week without items gives the fixed days only;
 * - independent weeks (DR R4, R12): Launch week 1 = the Weekly Items sheet;
 *   the 9th week after launch has no items (no loop); a Day 7 exclusive is
 *   granted once even if a later week reuses it; no week selector;
 * - live-ops: a started week is refused (DAILY_WEEK_STARTED), a future one
 *   validates; ADM-44 schedule flags weeks without items; players get 403.
 * The server clock is pinned per case; the guest users and their claims,
 * boosts and ledger rows are removed afterwards. `daily_reward_weeks` is
 * stubbed on the config read and only validated through T35, so the dev
 * config is not changed.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=daily-reward-calendar
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { ClockService } from '../src/modules/clock/clock.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { DAILY_REWARD_DEFAULTS } from '../src/modules/config/keys/daily-reward.schema';
import {
  DAILY_REWARD_WEEKS_DEFAULTS,
  type DailyRewardWeeksConfig,
} from '../src/modules/config/keys/daily-reward-weeks.schema';
import type { StoreConfig } from '../src/modules/config/keys/store.schema';

const MONDAY = new Date('2026-10-19T09:00:00.000Z'); // 12:00 Riyadh
const TUESDAY = new Date('2026-10-20T10:17:42.000Z');
const WEDNESDAY = new Date('2026-10-21T09:00:00.000Z');
const FRIDAY = new Date('2026-10-23T09:00:00.000Z');
const SUNDAY = new Date('2026-10-25T09:00:00.000Z');
/** Sunday of ISO week 2026-W52. */
const LATER_SUNDAY = new Date('2026-12-27T09:00:00.000Z');
const LIVE_OPS = 2;

describe('Daily Reward calendar (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let liveOps: GuestSession;
  let clockSpy: jest.SpyInstance;
  let configSpy: jest.SpyInstance | null = null;

  const at = (d: Date) => clockSpy.mockReturnValue(d);
  const userOid = () => new Types.ObjectId(player.mongoId);

  /**
   * Serves `weeks` as `daily_reward_weeks`, the GDD fixed days as
   * `daily_reward`, and `drops` as the store drop calendar (no dev config
   * write; dev may still hold the M04 version until the MF4 migration runs).
   * BF34a NEW-3: Day 5 is always that week's Thursday drop car, so the spec
   * owns the drops too (none unless a case stubs them).
   */
  const stubWeeks = (
    weeks: DailyRewardWeeksConfig,
    drops: StoreConfig['drops'] = [],
  ) => {
    configSpy?.mockRestore();
    const config = h.app.get(RemoteConfigService);
    const get = config.get.bind(config) as (key: string) => Promise<unknown>;
    configSpy = jest
      .spyOn(config, 'get')
      .mockImplementation((async (key: string) =>
        key === 'daily_reward_weeks'
          ? weeks
          : key === 'daily_reward'
            ? DAILY_REWARD_DEFAULTS
            : key === 'store'
              ? { ...((await get(key)) as StoreConfig), drops }
              : get(key)) as typeof config.get);
  };
  const weeksWith = (over: Partial<DailyRewardWeeksConfig>) => ({
    ...structuredClone(DAILY_REWARD_WEEKS_DEFAULTS),
    ...over,
  });

  beforeAll(async () => {
    h = await createE2eHarness();
    player = await h.auth('daily-calendar');
    liveOps = await h.auth('daily-calendar-liveops');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(liveOps.mongoId) },
        { $set: { role: LIVE_OPS } },
      );
    clockSpy = jest.spyOn(h.app.get(ClockService), 'now');
    // This spec owns the weekly items: none unless a case stubs them.
    stubWeeks(weeksWith({}));
  }, 180000);

  afterAll(async () => {
    configSpy?.mockRestore();
    clockSpy?.mockRestore();
    // Ledger rows are not in the generic cleanup list.
    await h.connection
      .collection('wallet_transactions')
      .deleteMany({ userId: userOid() })
      .catch(() => undefined);
    await closeHarness(h);
  }, 180000);

  const claim = () =>
    request(h.server)
      .post('/reward/claim')
      .send({})
      .set(h.authHeader(player.accessToken));
  const calendar = () =>
    request(h.server)
      .get('/reward/calendar')
      .set(h.authHeader(player.accessToken));

  it('Monday: one 150 RC ledger row; a repeat claim is 400 DAILY_REWARD_LOCKED', async () => {
    at(MONDAY);
    const first = await claim();
    expect(first.status).toBe(200);
    expect(first.body.message).toMatch(/claimed/i);
    const data = first.body.data;
    expect(data).toMatchObject({
      day_key: '2026-10-19',
      day: 1,
      iso_week: '2026-W43',
      first_claim: true,
      idempotent_replay: false,
      lxp_boost: null,
      item: null,
    });
    expect(data.rc.base).toBe(150);
    const index: number = data.rc.prosperity_index ?? 1;
    expect(data.rc.granted).toBe(Math.floor(150 * index));

    const rows = await h.connection
      .collection('wallet_transactions')
      .find({ userId: userOid(), source: 'daily_bonus' })
      .toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      currency: 'RC',
      direction: 'CREDIT',
      base: 150,
      amount: data.rc.granted,
      dayKey: '2026-10-19',
    });
    expect(String(rows[0]._id)).toBe(data.rc.transaction_id);

    const again = await claim();
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('DAILY_REWARD_LOCKED');

    // The shipped client's GET form is refused the same way.
    const legacy = await request(h.server)
      .get('/reward/claim?isBumper=false')
      .set(h.authHeader(player.accessToken));
    expect(legacy.status).toBe(400);
    expect(legacy.body.code).toBe('DAILY_REWARD_LOCKED');

    expect(
      await h.connection
        .collection('wallet_transactions')
        .countDocuments({ userId: userOid(), source: 'daily_bonus' }),
    ).toBe(1);
    expect(
      await h.connection
        .collection('daily_reward_claims')
        .countDocuments({ userId: userOid() }),
    ).toBe(1);
  });

  it('Tuesday: the 2× LXP boost ends 2 h after its claim; no RC', async () => {
    at(TUESDAY);
    const res = await claim();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      day: 2,
      rc: null,
      first_claim: false,
      claimed_at: TUESDAY.toISOString(),
      lxp_boost: {
        multiplier: 2,
        starts_at: TUESDAY.toISOString(),
        ends_at: new Date(TUESDAY.getTime() + 2 * 3_600_000).toISOString(),
      },
    });

    const boost = await h.connection
      .collection('lxp_boosts')
      .findOne({ userId: userOid() });
    expect(boost).toBeTruthy();
    expect(
      (boost!.endsAt as Date).getTime() - (boost!.startsAt as Date).getTime(),
    ).toBe(2 * 3_600_000);
    expect(
      await h.connection
        .collection('wallet_transactions')
        .countDocuments({ userId: userOid(), source: 'daily_bonus' }),
    ).toBe(1);
  });

  it('GET /reward/calendar: LOB-03 states, the active boost, a week without items', async () => {
    at(new Date(TUESDAY.getTime() + 30 * 60_000));
    const res = await calendar();
    expect(res.status).toBe(200);
    const view = res.body.data;
    expect(view).toMatchObject({
      today_key: '2026-10-20',
      today: 2,
      week_start: '2026-10-19',
      iso_week: '2026-W43',
      has_weekly_items: false,
      first_claim_done: true,
      active_lxp_boost: { multiplier: 2 },
    });
    expect(view).not.toHaveProperty('rotation_week');
    expect(view.days).toHaveLength(7);
    const states = view.days.map((d: { state: string }) => d.state);
    expect(states).toEqual([
      'CLAIMED',
      'CLAIMED',
      'LOCKED', // no Day 3 item this week
      'LOCKED',
      'LOCKED',
      'LOCKED',
      'LOCKED',
    ]);
    expect(view.days[2].item).toBeNull();
    // Saturday: the 2× LXP boost only, no RC (DR R13).
    expect(view.days[5]).toMatchObject({
      rc: null,
      lxp_boost: { multiplier: 2, duration_s: 14_400 },
    });
    expect(view.days[0].rc).toBe(150);
    expect(view.days[3].rc).toBe(200);
    expect(view.days[4]).toMatchObject({ item: null, rental: null });
  });

  it('there is no week selector: ?week= is ignored, the current week is served', async () => {
    at(WEDNESDAY);
    const res = await request(h.server)
      .get('/reward/calendar?week=2')
      .set(h.authHeader(player.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      week_start: '2026-10-19',
      iso_week: '2026-W43',
    });
    expect(res.body.data).not.toHaveProperty('selected_week');
  });

  describe('independent weeks (DR R4, R12, Weekly Items)', () => {
    it('the 9th week after launch has no items (no loop): Wednesday is 400', async () => {
      stubWeeks(weeksWith({ launch_start: '2026-08-24' }));
      at(WEDNESDAY);
      const cal = await calendar();
      expect(cal.body.data.has_weekly_items).toBe(false);
      expect(cal.body.data.days[2].item).toBeNull();
      const res = await claim();
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('DAILY_REWARD_LOCKED');
    });

    it('Launch week 1: Wednesday claims TRL-020; a repeat is 400', async () => {
      stubWeeks(weeksWith({ launch_start: '2026-10-19' }));
      at(WEDNESDAY);
      const cal = await calendar();
      expect(cal.body.data.has_weekly_items).toBe(true);
      expect(
        cal.body.data.days.map(
          (d: { item: { item_id: string } | null }) => d.item?.item_id ?? null,
        ),
      ).toEqual([null, null, 'TRL-020', null, null, null, 'TRL-021']);

      const first = await claim();
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({
        day: 3,
        iso_week: '2026-W43',
        item: {
          item_id: 'TRL-020',
          exclusive: false,
          // M15: TRL-020 is in the item master, so the claim grants it.
          status: 'granted',
        },
      });
      const again = await claim();
      expect(again.status).toBe(400);
      expect(again.body.code).toBe('DAILY_REWARD_LOCKED');
      const row = await h.connection
        .collection('daily_reward_claims')
        .findOne({ userId: userOid(), dayKey: '2026-10-21' });
      expect(row).toMatchObject({ isoWeek: '2026-W43', launchWeek: 1 });
    });

    it('Friday: the drop-car rental is recorded and granted once (M17)', async () => {
      const launch = weeksWith({ launch_start: '2026-10-19' });
      // NEW-3: admin keeps only the minutes; a stored car is ignored and the
      // car is the debut car of that week's Thursday drop (8 PM GST).
      launch.launch_weeks[0].day5 = { car_id: 'CAR-001', minutes: 30 };
      stubWeeks(launch, [
        {
          id: 'DROP-90',
          name: 'E2E drop',
          cars: ['CAR-031'],
          accessories: [],
          at: '2026-10-22T16:00:00.000Z',
        },
      ]);
      at(FRIDAY);
      const cal = await calendar();
      expect(cal.body.data.days[4]).toMatchObject({
        state: 'AVAILABLE',
        item: null,
        rental: { car_id: 'CAR-031', minutes: 30 },
      });
      const res = await claim();
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        day: 5,
        rc: null,
        item: null,
        rental: {
          car_id: 'CAR-031',
          minutes: 30,
          use_by: '2026-10-25T21:00:00.000Z',
          status: 'granted',
        },
      });
      const again = await claim();
      expect(again.status).toBe(400);
      const row = await h.connection
        .collection('daily_reward_claims')
        .findOne({ userId: userOid(), dayKey: '2026-10-23' });
      expect(row?.rental).toMatchObject({
        carId: 'CAR-031',
        grantKey: `daily_rental:${player.mongoId}:2026-W43`,
        status: 'granted',
      });
      // M17 StoreRentalService: one rental row on the weekly key, timer not started.
      const rental = await h.connection.collection('store_rentals').findOne({
        key: `daily_rental:${player.mongoId}:2026-W43`,
      });
      expect(rental).toMatchObject({
        carCode: 'CAR-031',
        kind: 'daily',
        minutes: 30,
        startedAt: null,
        status: 'granted',
      });
      expect(String(row?.rental?.rentalId)).toBe(String(rental?._id));
    });

    it('a Day 7 exclusive is granted once, even if a later week reuses it', async () => {
      const launch = weeksWith({ launch_start: '2026-10-19' });
      stubWeeks(launch);
      at(SUNDAY);
      const sun = await claim();
      expect(sun.status).toBe(200);
      expect(sun.body.data.item).toMatchObject({
        item_id: 'TRL-021',
        exclusive: true,
      });
      expect(sun.body.data.item.status).not.toBe('already_owned');

      // Stubbed past the schema (it refuses a reused exclusive).
      const { week: _w, ...items } = launch.launch_weeks[0];
      stubWeeks({ ...launch, weeks: [{ iso_week: '2026-W52', ...items }] });
      at(LATER_SUNDAY);
      const later = await claim();
      expect(later.status).toBe(200);
      expect(later.body.data.item).toMatchObject({
        item_id: 'TRL-021',
        status: 'already_owned',
      });
      expect(
        await h.connection.collection('daily_reward_claims').countDocuments({
          userId: userOid(),
          'item.grantKey': `daily_exclusive:${player.mongoId}:TRL-021`,
        }),
      ).toBe(1);
      stubWeeks(weeksWith({}));
    });
  });

  describe('live-ops weekly items (T35, ADM-44)', () => {
    const validate = (payload: unknown) =>
      request(h.server)
        .post('/config/admin/daily_reward_weeks/validate')
        .send({ payload })
        .set(h.authHeader(liveOps.accessToken));
    const entry = (iso_week: string) => ({
      iso_week,
      day3: {
        item_id: 'TRL-901',
        name: { en: 'A', ar: null },
        asset_ref: null,
      },
      day5: { car_id: 'CAR-031', minutes: 30 },
      day7: {
        item_id: 'TRL-903',
        name: { en: 'C', ar: null },
        asset_ref: null,
      },
    });

    beforeAll(() => configSpy?.mockRestore());

    it('a week that has started is refused; a future week validates', async () => {
      at(WEDNESDAY); // current week 2026-W43
      const active = await h.app
        .get(RemoteConfigService)
        .getActive('daily_reward_weeks', { fresh: true });
      const base = active.payload;
      if (base.launch_start) return; // a live launch on this DB: not ours to probe

      const started = await validate({
        ...base,
        weeks: [...base.weeks, entry('2026-W43')],
      });
      expect(started.status).toBe(200);
      expect(started.body.data).toMatchObject({
        valid: false,
        issues: [expect.objectContaining({ path: 'weeks.2026-W43' })],
      });

      const future = await validate({
        ...base,
        weeks: [...base.weeks, entry('2026-W45')],
      });
      expect(future.body.data).toMatchObject({ valid: true });

      const reused = await validate({
        ...base,
        weeks: [
          ...base.weeks,
          { ...entry('2026-W45'), day7: base.launch_weeks[0].day7 },
        ],
      });
      expect(reused.body.data.valid).toBe(false);
    });

    it('ADM-44 schedule: 12 weeks from the current one; players get 403', async () => {
      at(WEDNESDAY);
      const res = await request(h.server)
        .get('/reward/admin/weeks')
        .set(h.authHeader(liveOps.accessToken));
      expect(res.status).toBe(200);
      const rows = res.body.data;
      expect(rows).toHaveLength(12);
      expect(rows[0]).toMatchObject({ iso_week: '2026-W43', current: true });
      for (const row of rows) {
        expect(row.warning === null).toBe(row.source !== 'none');
      }

      const denied = await request(h.server)
        .get('/reward/admin/weeks')
        .set(h.authHeader(player.accessToken));
      expect(denied.status).toBe(403);
    });
  });
});
