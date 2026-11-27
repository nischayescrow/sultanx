import { ClockService } from '../clock/clock.service';
import { DAILY_REWARD_DEFAULTS } from '../config/keys/daily-reward.schema';
import { ECONOMY_DEFAULTS } from '../config/keys/economy.schema';
import {
  SUBSCRIPTIONS_DEFAULTS,
  subscriptionsSchema,
} from '../config/keys/subscriptions.schema';
import { AbHooksService } from './ab-hooks.service';

/** BF16: AbHooksService audience, exclusions, fail-safe and exposure. */

const USER = '64b000000000000000000001';
const ALT = 'falcon_vault_399';
const SUBS = subscriptionsSchema.parse({
  ...SUBSCRIPTIONS_DEFAULTS,
  alt_products: [{ kind: 'falcon', product_id: ALT, usd: 3.99, enabled: true }],
});
const WEEK = new Date('2027-01-03T21:00:00Z'); // Mon 2027-01-04 00:00 Riyadh
const NOW = new Date('2027-01-06T09:00:00Z');

function make(opts: {
  assignment?: { variant: string; params: Record<string, unknown> } | null;
  user?: { createdAt?: Date; completedMatches?: number } | null;
  exposed?: string | null;
  throws?: boolean;
}) {
  const calls: { at: Date; country?: string | null }[] = [];
  const ab = {
    assignmentAt: jest.fn(
      async (
        _u: string,
        _e: string,
        at: Date,
        _now: Date,
        ctx: { country?: string | null } = {},
      ) => {
        if (opts.throws) throw new Error('down');
        calls.push({ at, country: ctx.country });
        return opts.assignment === undefined
          ? null
          : opts.assignment && { ...opts.assignment, paused: false };
      },
    ),
  };
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(NOW);
  const exposures = {
    exposeOnce: jest.fn(async () => true),
    exposureOf: jest.fn(async () => opts.exposed ?? null),
  };
  const users = {
    findById: jest.fn(() => ({
      lean: async () => (opts.user === undefined ? null : opts.user),
    })),
  };
  const svc = new AbHooksService(
    ab as never,
    clock,
    exposures as never,
    users as never,
  );
  return { svc, ab, calls, exposures };
}

const old = {
  createdAt: new Date('2026-12-01T00:00:00Z'),
  completedMatches: 40,
};

describe('AbHooksService · EX-006 Daily Bonus shape', () => {
  const B = {
    variant: 'B',
    params: { 'daily_reward.bonus_rc_shape': { day1: 175, day4: 175 } },
  };

  it('gives B its shape for the week, read at the week start', async () => {
    const { svc, calls } = make({ assignment: B, user: old });
    const r = await svc.dailyRewardFor(USER, WEEK, DAILY_REWARD_DEFAULTS);
    expect(r.arm).toEqual({ variant: 'B', value: { day1: 175, day4: 175 } });
    expect(r.config.days.day1.rc).toBe(175);
    expect(r.config.days.day4.rc).toBe(175);
    expect(calls[0].at).toEqual(WEEK);
  });

  it('control is an arm (exposed) with the live shape', async () => {
    const { svc } = make({
      assignment: { variant: 'A', params: {} },
      user: old,
    });
    const r = await svc.dailyRewardFor(USER, WEEK, DAILY_REWARD_DEFAULTS);
    expect(r.arm).toEqual({ variant: 'A', value: { day1: 150, day4: 200 } });
    expect(r.config).toEqual(DAILY_REWARD_DEFAULTS);
  });

  it('excludes installs before D3 at the week start', async () => {
    // Installed Saturday (Riyadh) → Monday is D2.
    const young = { createdAt: new Date('2027-01-02T09:00:00Z') };
    const { svc } = make({ assignment: B, user: young });
    const r = await svc.dailyRewardFor(USER, WEEK, DAILY_REWARD_DEFAULTS);
    expect(r.arm).toBeNull();
    expect(r.config).toEqual(DAILY_REWARD_DEFAULTS);
    // Installed Friday → Monday is D3: in.
    const d3 = { createdAt: new Date('2027-01-01T09:00:00Z') };
    expect(
      (
        await make({ assignment: B, user: d3 }).svc.dailyShape(
          USER,
          WEEK,
          DAILY_REWARD_DEFAULTS,
        )
      )?.variant,
    ).toBe('B');
  });

  it('falls back to control on a bad shape, an unknown Captain or a read failure', async () => {
    const bad = {
      variant: 'B',
      params: { 'daily_reward.bonus_rc_shape': { day1: 300, day4: 300 } },
    };
    for (const m of [
      make({ assignment: bad, user: old }),
      make({ assignment: B, user: null }),
      make({ assignment: B, user: old, throws: true }),
      make({ assignment: null, user: old }),
    ]) {
      const r = await m.svc.dailyRewardFor(USER, WEEK, DAILY_REWARD_DEFAULTS);
      expect(r.arm).toBeNull();
      expect(r.config).toEqual(DAILY_REWARD_DEFAULTS);
    }
  });

  it('exposes EX-006 once with the variant', async () => {
    const { svc, exposures } = make({});
    await svc.exposeDailyShape(USER, 'B');
    expect(exposures.exposeOnce).toHaveBeenCalledWith(USER, 'EX-006', 'B');
  });
});

describe('AbHooksService · EX-007 daily mission RC', () => {
  const B = {
    variant: 'B',
    params: {
      'economy.mission_rc_table.daily': { easy: 15, medium: 25, hard: 35 },
    },
  };
  const T = ECONOMY_DEFAULTS.mission_rc_table;

  it('Match-10+ Captains in B get 15/25/35 for the day; weekly unchanged', async () => {
    const { svc } = make({ assignment: B, user: { completedMatches: 10 } });
    const r = await svc.missionTable(USER, WEEK, T);
    expect(r.table.daily).toEqual({ easy: 15, medium: 25, hard: 35 });
    expect(r.table.weekly).toEqual(T.weekly);
    expect(r.arm?.variant).toBe('B');
  });

  it('below 10 matches, outside or failing: the live table, no arm', async () => {
    for (const m of [
      make({ assignment: B, user: { completedMatches: 9 } }),
      make({ assignment: null, user: old }),
      make({ assignment: B, user: old, throws: true }),
    ]) {
      expect(await m.svc.missionTable(USER, WEEK, T)).toEqual({
        table: T,
        arm: null,
      });
    }
  });
});

describe('AbHooksService · EX-013 Falcon Vault price', () => {
  const B = { variant: 'B', params: { 'subscriptions.falcon_product': ALT } };
  const input = (over = {}) => ({
    country: 'eg',
    cfg: SUBS,
    subscriber: false,
    ...over,
  });

  it('Match-15+ non-subscribers in B are offered the second product; country passed upper-case', async () => {
    const { svc, calls } = make({
      assignment: B,
      user: { completedMatches: 15 },
    });
    expect(await svc.falconProduct(USER, input())).toEqual({
      variant: 'B',
      value: ALT,
    });
    expect(calls[0]).toEqual({ at: NOW, country: 'EG' });
  });

  it('control offers the live Falcon product', async () => {
    const { svc } = make({
      assignment: { variant: 'A', params: {} },
      user: { completedMatches: 20 },
    });
    expect(await svc.falconProduct(USER, input())).toEqual({
      variant: 'A',
      value: 'falcon_vault',
    });
  });

  it('excludes subscribers and Captains under 15 matches, unless already exposed', async () => {
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 30 },
      }).svc.falconProduct(USER, input({ subscriber: true })),
    ).toBeNull();
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 14 },
      }).svc.falconProduct(USER, input()),
    ).toBeNull();
    // Sticky: a B Captain who subscribed keeps B.
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 30 },
        exposed: 'B',
      }).svc.falconProduct(USER, input({ subscriber: true })),
    ).toEqual({ variant: 'B', value: ALT });
  });

  it('no arm when the product is not on sale or the read fails', async () => {
    const off = subscriptionsSchema.parse({ ...SUBS, alt_products: [] });
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 30 },
      }).svc.falconProduct(USER, input({ cfg: off })),
    ).toBeNull();
    expect(
      await make({ assignment: B, user: old, throws: true }).svc.falconProduct(
        USER,
        input(),
      ),
    ).toBeNull();
  });
});
