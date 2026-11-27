import { Logger } from '@nestjs/common';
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
  user?: {
    createdAt?: Date;
    completedMatches?: number;
    isTestAccount?: boolean;
  } | null;
  exposed?: string | null;
  throws?: boolean;
  cheat?: boolean;
  /** The live registry's arm (read at NOW); default = the term-start arm. */
  live?: { variant: string; params: Record<string, unknown> } | null;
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
        const src =
          opts.live !== undefined && at.getTime() === NOW.getTime()
            ? opts.live
            : opts.assignment;
        return src === undefined ? null : src && { ...src, paused: false };
      },
    ),
  };
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(NOW);
  const exposures = {
    exposeOnce: jest.fn(async () => true),
    exposureOf: jest.fn(async () => opts.exposed ?? null),
    notePurchase: jest.fn(async () => ({ bought: false, flagged: false })),
    flagCounts: jest.fn(
      async (): Promise<{ buyers: number; flagged: number } | null> => ({
        buyers: 0,
        flagged: 0,
      }),
    ),
  };
  const users = {
    findById: jest.fn(() => ({
      lean: async () => (opts.user === undefined ? null : opts.user),
    })),
  };
  const exclusions = {
    cheatFlagged: jest.fn(async () => opts.cheat === true),
  };
  const svc = new AbHooksService(
    ab as never,
    clock,
    exposures as never,
    users as never,
    exclusions as never,
  );
  return { svc, ab, calls, exposures, exclusions };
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

  it('excludes test accounts and cheat-flagged Captains (judged now)', async () => {
    const test = make({
      assignment: B,
      user: { completedMatches: 40, isTestAccount: true },
    });
    expect((await test.svc.missionTable(USER, WEEK, T)).arm).toBeNull();
    const cheat = make({ assignment: B, user: old, cheat: true });
    expect(await cheat.svc.missionTable(USER, WEEK, T)).toEqual({
      table: T,
      arm: null,
    });
    expect(cheat.exclusions.cheatFlagged).toHaveBeenCalledWith(USER, NOW);
  });

  it('a Captain already exposed keeps the arm (exclusions apply at assignment)', async () => {
    const m = make({
      assignment: B,
      user: { completedMatches: 3, isTestAccount: true },
      cheat: true,
      exposed: 'B',
    });
    const r = await m.svc.missionTable(USER, WEEK, T);
    expect(r.arm?.variant).toBe('B');
    expect(r.table.daily).toEqual({ easy: 15, medium: 25, hard: 35 });
    expect(m.exclusions.cheatFlagged).not.toHaveBeenCalled();
  });

  it('a failing cheat check falls back to control', async () => {
    const m = make({ assignment: B, user: old });
    m.exclusions.cheatFlagged.mockRejectedValueOnce(new Error('down'));
    expect((await m.svc.missionTable(USER, WEEK, T)).arm).toBeNull();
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
    falconEver: false,
    ...over,
  });

  it('Match-15+ Captains in B are offered the second product; country passed upper-case', async () => {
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

  it('excludes current or past Falcon Vault holders and Captains under 15 matches, unless already exposed', async () => {
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 30 },
      }).svc.falconProduct(USER, input({ falconEver: true })),
    ).toBeNull();
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 14 },
      }).svc.falconProduct(USER, input()),
    ).toBeNull();
    // Sticky: a B Captain who bought the Falcon Vault keeps B.
    expect(
      await make({
        assignment: B,
        user: { completedMatches: 30 },
        exposed: 'B',
      }).svc.falconProduct(USER, input({ falconEver: true })),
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

describe('AbHooksService · pause / stop mid-term (Maulik §83 #3)', () => {
  const B6 = {
    variant: 'B',
    params: { 'daily_reward.bonus_rc_shape': { day1: 175, day4: 175 } },
  };
  const B7 = {
    variant: 'B',
    params: {
      'economy.mission_rc_table.daily': { easy: 15, medium: 25, hard: 35 },
    },
  };
  const T = ECONOMY_DEFAULTS.mission_rc_table;

  it('EX-006 paused mid-week: no new assignment; an exposed Captain finishes the week', async () => {
    const fresh = make({ assignment: B6, user: old, live: null });
    expect(
      await fresh.svc.dailyShape(USER, WEEK, DAILY_REWARD_DEFAULTS),
    ).toBeNull();
    expect(fresh.calls.map((c) => c.at)).toEqual([WEEK, NOW]);

    const inArm = make({ assignment: B6, user: old, live: null, exposed: 'B' });
    expect(
      (await inArm.svc.dailyShape(USER, WEEK, DAILY_REWARD_DEFAULTS))?.variant,
    ).toBe('B');
  });

  it('EX-007 stopped or ramped down mid-day: control for Captains not yet in the arm', async () => {
    for (const live of [null, { variant: 'A', params: {} }]) {
      const m = make({ assignment: B7, user: old, live });
      expect(await m.svc.missionTable(USER, WEEK, T)).toEqual({
        table: T,
        arm: null,
      });
    }
    const inArm = make({ assignment: B7, user: old, live: null, exposed: 'B' });
    expect((await inArm.svc.missionTable(USER, WEEK, T)).table.daily).toEqual({
      easy: 15,
      medium: 25,
      hard: 35,
    });
  });

  it('the next term reads the paused registry: control for everyone', async () => {
    const m = make({ assignment: null, user: old, exposed: 'B' });
    expect(await m.svc.missionTable(USER, WEEK, T)).toEqual({
      table: T,
      arm: null,
    });
  });
});

describe('AbHooksService · EX-013 purchase: buyers and country mismatch (Maulik §84)', () => {
  const USER = '64b000000000000000000001';

  function withLog() {
    const t = make({});
    const error = jest
      .spyOn((t.svc as unknown as { logger: Logger }).logger, 'error')
      .mockImplementation(() => undefined);
    return { ...t, error };
  }

  it('a mismatch flags the EX-013 exposure country_mismatch (arm untouched)', async () => {
    const t = withLog();
    t.exposures.notePurchase.mockResolvedValueOnce({
      bought: true,
      flagged: true,
    });
    t.exposures.flagCounts.mockResolvedValueOnce({ buyers: 100, flagged: 1 });
    await t.svc.noteFalconPurchase(USER, { countryMismatch: true });
    expect(t.exposures.notePurchase).toHaveBeenCalledWith(
      USER,
      'EX-013',
      'country_mismatch',
    );
    expect(t.exposures.exposeOnce).not.toHaveBeenCalled();
    expect(t.error).not.toHaveBeenCalled();
  });

  it('no mismatch: only the buyer mark', async () => {
    const t = withLog();
    await t.svc.noteFalconPurchase(USER, { countryMismatch: false });
    expect(t.exposures.notePurchase).toHaveBeenCalledWith(
      USER,
      'EX-013',
      undefined,
    );
    // Nothing written (not exposed): no count read.
    expect(t.exposures.flagCounts).not.toHaveBeenCalled();
  });

  it('one alert when the share first goes above 2 %, none after, no personal data', async () => {
    const t = withLog();
    t.exposures.notePurchase.mockResolvedValue({ bought: true, flagged: true });
    t.exposures.flagCounts.mockResolvedValueOnce({ buyers: 51, flagged: 2 });
    await t.svc.noteFalconPurchase(USER, { countryMismatch: true });
    expect(t.error).toHaveBeenCalledTimes(1);
    expect(String(t.error.mock.calls[0][0])).toContain('2 / 51');
    expect(String(t.error.mock.calls[0][0])).not.toContain(USER);
    t.exposures.flagCounts.mockResolvedValueOnce({ buyers: 52, flagged: 3 });
    await t.svc.noteFalconPurchase(USER, { countryMismatch: true });
    expect(t.error).toHaveBeenCalledTimes(1);
  });

  it('a count read failure skips the alert check', async () => {
    const t = withLog();
    t.exposures.notePurchase.mockResolvedValueOnce({
      bought: true,
      flagged: true,
    });
    t.exposures.flagCounts.mockResolvedValueOnce(null);
    await t.svc.noteFalconPurchase(USER, { countryMismatch: true });
    expect(t.error).not.toHaveBeenCalled();
  });
});
