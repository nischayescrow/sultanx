/**
 * Daily Reward weekly calendar (P5.7, T27) against the development Mongo:
 * - a Monday claim writes one 50 RC ledger row (source daily_bonus, ×
 *   Prosperity); a repeat claim is 400 DAILY_REWARD_LOCKED (once per day);
 * - the Tuesday 1.5× LXP boost ends 2 h after its claim;
 * - LOB-03 states; Wednesday without a rotation anchor is locked;
 * - the 8-week rotation loops: day 57 after the anchor is week 1 (DR R12).
 * The server clock is pinned per case; the guest user and its claims,
 * boosts and ledger rows are removed afterwards. The rotation anchor is
 * stubbed on the config read, so the dev config is not changed.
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
import type { DailyRewardConfig } from '../src/modules/config/keys/daily-reward.schema';

const MONDAY = new Date('2026-10-19T09:00:00.000Z'); // 12:00 Riyadh
const TUESDAY = new Date('2026-10-20T10:17:42.000Z');
const WEDNESDAY = new Date('2026-10-21T09:00:00.000Z');
/** Anchor 8 weeks before MONDAY: 2026-10-19 is day 57 of the rotation. */
const LOOP_ANCHOR = '2026-08-24';

describe('Daily Reward calendar (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let clockSpy: jest.SpyInstance;

  const at = (d: Date) => clockSpy.mockReturnValue(d);
  const userOid = () => new Types.ObjectId(player.mongoId);

  beforeAll(async () => {
    h = await createE2eHarness();
    player = await h.auth('daily-calendar');
    clockSpy = jest.spyOn(h.app.get(ClockService), 'now');
  }, 180000);

  afterAll(async () => {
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

  it('Monday: one 50 RC ledger row; a repeat claim is 400 DAILY_REWARD_LOCKED', async () => {
    at(MONDAY);
    const first = await claim();
    expect(first.status).toBe(200);
    expect(first.body.message).toMatch(/claimed/i);
    const data = first.body.data;
    expect(data).toMatchObject({
      day_key: '2026-10-19',
      day: 1,
      first_claim: true,
      idempotent_replay: false,
      lxp_boost: null,
      item: null,
    });
    expect(data.rc.base).toBe(50);
    const index: number = data.rc.prosperity_index ?? 1;
    expect(data.rc.granted).toBe(Math.floor(50 * index));

    const rows = await h.connection
      .collection('wallet_transactions')
      .find({ userId: userOid(), source: 'daily_bonus' })
      .toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      currency: 'RC',
      direction: 'CREDIT',
      base: 50,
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

  it('Tuesday: the 1.5× LXP boost ends 2 h after its claim; no RC', async () => {
    at(TUESDAY);
    const res = await claim();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      day: 2,
      rc: null,
      first_claim: false,
      claimed_at: TUESDAY.toISOString(),
      lxp_boost: {
        multiplier: 1.5,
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

  it('GET /reward/calendar: LOB-03 states and the active boost', async () => {
    at(new Date(TUESDAY.getTime() + 30 * 60_000));
    const res = await request(h.server)
      .get('/reward/calendar')
      .set(h.authHeader(player.accessToken));
    expect(res.status).toBe(200);
    const view = res.body.data;
    expect(view).toMatchObject({
      today_key: '2026-10-20',
      today: 2,
      first_claim_done: true,
      active_lxp_boost: { multiplier: 1.5 },
    });
    expect(view.days).toHaveLength(7);
    const states = view.days.map((d: { state: string }) => d.state);
    expect(states.slice(0, 2)).toEqual(['CLAIMED', 'CLAIMED']);
    // Wednesday: TOMORROW once a rotation anchor is set, else LOCKED.
    expect(states[2]).toBe(view.rotation_week === null ? 'LOCKED' : 'TOMORROW');
    expect(states[3]).toBe('LOCKED');
    expect(view.days[5]).toMatchObject({
      rc: 200,
      lxp_boost: { multiplier: 2, duration_s: 14_400 },
    });
  });

  it('Wednesday without a rotation anchor: 400 DAILY_REWARD_LOCKED', async () => {
    at(WEDNESDAY);
    const cal = await request(h.server)
      .get('/reward/calendar')
      .set(h.authHeader(player.accessToken));
    if (cal.body.data.rotation_week !== null) return; // anchor set on this DB
    const res = await claim();
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DAILY_REWARD_LOCKED');
  });

  describe('8-week loop (DR R12)', () => {
    let configSpy: jest.SpyInstance;

    beforeEach(() => {
      const config = h.app.get(RemoteConfigService);
      const get = config.get.bind(config) as (key: string) => Promise<unknown>;
      configSpy = jest.spyOn(config, 'get').mockImplementation((async (
        key: string,
      ) => {
        const payload = await get(key);
        return key === 'daily_reward'
          ? {
              ...(payload as DailyRewardConfig),
              rotation_anchor: LOOP_ANCHOR,
            }
          : payload;
      }) as typeof config.get);
    });

    afterEach(() => configSpy.mockRestore());

    it('day 57 after the anchor is rotation week 1 with the week-1 items', async () => {
      at(MONDAY);
      const res = await request(h.server)
        .get('/reward/calendar')
        .set(h.authHeader(player.accessToken));
      expect(res.status).toBe(200);
      const view = res.body.data;
      expect(view.rotation_week).toBe(1);
      expect(view.weeks_available).toBe(8);
      expect(view.days[2].item.item_id).toBe('TRL-020');
      expect(view.days[4].item.item_id).toBe('STK-006');
      expect(view.days[6].item).toMatchObject({
        item_id: 'TRL-021',
        exclusive: true,
      });
    });

    it('Wednesday of the 9th week claims the week-1 Day 3 item; a repeat is 400', async () => {
      at(WEDNESDAY);
      const first = await claim();
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({
        day: 3,
        rotation_week: 1,
        idempotent_replay: false,
        item: { item_id: 'TRL-020', exclusive: false },
      });

      const again = await claim();
      expect(again.status).toBe(400);
      expect(again.body.code).toBe('DAILY_REWARD_LOCKED');
      expect(
        await h.connection
          .collection('daily_reward_claims')
          .countDocuments({ userId: userOid(), dayKey: '2026-10-21' }),
      ).toBe(1);
    });

    it('week 8 of the current loop is 7 weeks ahead and LOCKED', async () => {
      at(WEDNESDAY);
      const res = await request(h.server)
        .get('/reward/calendar?week=8')
        .set(h.authHeader(player.accessToken));
      expect(res.status).toBe(200);
      expect(res.body.data.days[0].day_key).toBe('2026-12-07');
      expect(
        res.body.data.days.every(
          (d: { state: string }) => d.state === 'LOCKED',
        ),
      ).toBe(true);
    });
  });

  it('validates the week selector', async () => {
    for (const week of ['0', 'abc', '9999']) {
      const res = await request(h.server)
        .get(`/reward/calendar?week=${week}`)
        .set(h.authHeader(player.accessToken));
      expect(res.status).toBe(400);
    }
    const preview = await request(h.server)
      .get('/reward/calendar?week=2')
      .set(h.authHeader(player.accessToken));
    expect(preview.status).toBe(200);
    expect(preview.body.data.selected_week).toBe(2);
    expect(preview.body.data.days[2].item.item_id).toBe('UGL-013');
  });
});
