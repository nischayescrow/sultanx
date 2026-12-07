import {
  LOBBY_DEFAULTS,
  lobbySchema,
} from '@/modules/config/keys/lobby.schema';
import { bandAt, formGroups, type QueueCandidate } from './matchmaking.matcher';
import { armBand, MatchmakingService } from './matchmaking.service';

/**
 * BF26 EX-005 "MMR band + widening" (A/B Specs, Ashish 2026-11-28: A ±100
 * +25 / 30 s, B ±150 +50 / 30 s, both cap at ±400; test and cheat-flagged
 * accounts excluded; exposure at the first search start).
 */
const SEC = 1000;
const now = 1_000 * SEC;
const c = (
  userId: string,
  waitedS: number,
  mmr: number,
  band?: QueueCandidate['band'],
): QueueCandidate => ({
  userId,
  mmr,
  pool: 'open',
  queuedAt: now - waitedS * SEC,
  ...(band ? { band } : {}),
});
const duel = { size: 2, band: null, botFillWaitMs: 300 * SEC, now };
const A = { band: 100, widen: 25, widenEveryMs: 30 * SEC, cap: 400 };
const B = { band: 150, widen: 50, widenEveryMs: 30 * SEC, cap: 400 };
const A_CONFIG = {
  mmr_band: 100,
  mmr_band_widen: 25,
  mmr_band_widen_every_s: 30,
  mmr_band_cap: 400,
};

/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261128100000-bf26Ex005MatchmakingBands.js') as {
    ARM_A: Record<string, number>;
    upgrade: (p: unknown) => {
      payload: { modes: Record<string, Record<string, unknown>> };
      changes: { mode: string; field: string }[];
    } | null;
  };

describe('EX-005 control arm A = the Lobby Config default (Maulik §89 #2)', () => {
  it('Drift Duel and Elimination default to ±100, +25 / 30 s, cap ±400', () => {
    for (const mode of ['drift_duel', 'elimination'] as const) {
      expect(LOBBY_DEFAULTS.modes[mode]).toMatchObject(A_CONFIG);
    }
  });

  it('a stored lobby without the widening fields parses to arm A widening + cap', () => {
    const stored = JSON.parse(JSON.stringify(LOBBY_DEFAULTS)) as {
      modes: Record<string, Record<string, unknown>>;
    };
    delete stored.modes.drift_duel.mmr_band_widen;
    delete stored.modes.drift_duel.mmr_band_cap;
    delete stored.modes.drift_duel.mmr_band_widen_every_s;
    const parsed = lobbySchema.parse(stored);
    expect(parsed.modes.drift_duel).toMatchObject(A_CONFIG);
  });

  it('the default band widens in arm A steps and stops at 400; arm B params widen in B steps', () => {
    const s = LOBBY_DEFAULTS.modes.drift_duel;
    // No arm (control A, or not in the test): the matcher's mode band.
    expect(armBand('drift_duel', s, {})).toBeUndefined();
    const live = {
      band: s.mmr_band,
      widen: s.mmr_band_widen,
      widenEveryMs: s.mmr_band_widen_every_s * SEC,
      cap: s.mmr_band_cap,
    };
    expect(
      [0, 29, 30, 60, 90, 330, 360, 3600].map((t) => bandAt(live, t * SEC)),
    ).toEqual([100, 100, 125, 150, 175, 375, 400, 400]);
    const b = armBand('drift_duel', s, {
      'EX-005': {
        variant: 'B',
        paused: false,
        params: {
          'lobby.modes.drift_duel.mmr_band': 150,
          'lobby.modes.drift_duel.mmr_band_widen': 50,
        },
      },
    } as never)!;
    expect(
      [0, 29, 30, 60, 90, 120, 150, 600].map((t) => bandAt(b, t * SEC)),
    ).toEqual([150, 150, 200, 250, 300, 350, 400, 400]);
  });
});

describe('migration bf26Ex005MatchmakingBands', () => {
  const before = () => {
    const p = JSON.parse(JSON.stringify(LOBBY_DEFAULTS)) as {
      modes: Record<string, Record<string, unknown>>;
    };
    for (const m of ['drift_duel', 'elimination']) {
      p.modes[m].mmr_band = null;
      p.modes[m].mmr_band_widen = null;
      p.modes[m].mmr_band_cap = null;
      delete p.modes[m].mmr_band_widen_every_s;
    }
    return p;
  };

  it('sets the unset fields of both queued modes to arm A; result is a valid lobby config', () => {
    const up = migration.upgrade(before())!;
    for (const m of ['drift_duel', 'elimination']) {
      expect(up.payload.modes[m]).toMatchObject(A_CONFIG);
    }
    expect(up.changes).toHaveLength(8);
    expect(lobbySchema.safeParse(up.payload).success).toBe(true);
    expect(up.payload.modes.training).toEqual(before().modes.training);
  });

  it('values live ops already set stay; a second run changes nothing', () => {
    const p = before();
    p.modes.elimination.mmr_band = 120;
    const up = migration.upgrade(p)!;
    expect(up.payload.modes.elimination.mmr_band).toBe(120);
    expect(up.payload.modes.drift_duel.mmr_band).toBe(100);
    expect(migration.upgrade(up.payload)).toBeNull();
    expect(migration.upgrade({})).toBeNull();
    expect(migration.upgrade(null)).toBeNull();
    expect(migration.ARM_A).toEqual(A_CONFIG);
  });
});

describe('bandAt (EX-005 widening)', () => {
  it('A ±100 widening 25/30 s; B ±150 widening 50/30 s', () => {
    expect([0, 29, 30, 59, 60, 95].map((s) => bandAt(A, s * SEC))).toEqual([
      100, 100, 125, 125, 150, 175,
    ]);
    expect([0, 30, 60].map((s) => bandAt(B, s * SEC))).toEqual([150, 200, 250]);
  });

  it('both arms stop at the ±400 cap (A after 360 s, B after 150 s)', () => {
    expect([330, 360, 390, 3_600].map((s) => bandAt(A, s * SEC))).toEqual([
      375, 400, 400, 400,
    ]);
    expect([120, 150, 180].map((s) => bandAt(B, s * SEC))).toEqual([
      350, 400, 400,
    ]);
    expect(bandAt({ ...A, cap: null }, 390 * SEC)).toBe(425);
    expect(bandAt({ ...A, band: 500, widen: null }, 0)).toBe(400);
  });

  it('no band stays no band; no widening keeps the start band', () => {
    expect(bandAt({ ...A, band: null }, 90 * SEC)).toBeNull();
    expect(bandAt({ ...A, widen: null }, 90 * SEC)).toBe(100);
    expect(bandAt(A, -5 * SEC)).toBe(100);
  });
});

describe('formGroups with an arm band', () => {
  it('the anchor’s band widens with its wait', () => {
    const rows = (w: number) => [c('a', w, 0, A), c('b', 1, 140, A)];
    expect(formGroups(rows(10), duel)).toEqual([]);
    expect(formGroups(rows(60), duel)).toEqual([
      { userIds: ['a', 'b'], aiFill: 0 },
    ]);
  });

  it('each search keeps its own arm: a B search reaches 140 at once, two A searches do not', () => {
    expect(
      formGroups([c('a', 10, 0, B), c('b', 1, 140, A)], duel),
    ).toHaveLength(1);
    // The A anchor skips b; b's own B band (150) then reaches a.
    expect(
      formGroups([c('a', 10, 0, A), c('b', 1, 140, B)], duel),
    ).toHaveLength(1);
    expect(
      formGroups([c('a', 10, 0, A), c('b', 1, 140, A)], duel),
    ).toHaveLength(0);
  });

  it('past the cap a far Captain is never taken; bot-fill still forms the group', () => {
    const rows = [c('a', 600, 0, A), c('b', 1, 450, A)];
    // 10 min of widening would reach 475; the cap keeps it at 400.
    expect(formGroups(rows, { ...duel, botFillWaitMs: 3_600 * SEC })).toEqual(
      [],
    );
    // Past the bot-fill wait the anchor's group forms with bots, b stays out.
    expect(formGroups(rows, duel)).toEqual([{ userIds: ['a'], aiFill: 1 }]);
  });

  it('Captains without an arm use the mode band and its widening', () => {
    const mode = { ...duel, band: 100, widen: 25, widenEveryMs: 30 * SEC };
    expect(formGroups([c('a', 10, 0), c('b', 1, 120)], mode)).toEqual([]);
    expect(formGroups([c('a', 30, 0), c('b', 1, 120)], mode)).toHaveLength(1);
    // Default: no widening (today's Lobby Config).
    expect(
      formGroups([c('a', 60, 0), c('b', 1, 120)], { ...duel, band: 100 }),
    ).toEqual([]);
  });
});

describe('armBand', () => {
  const settings = {
    ...LOBBY_DEFAULTS.modes.drift_duel,
    mmr_band: 100,
    mmr_band_widen: 25,
    mmr_band_widen_every_s: 30,
    mmr_band_cap: 400,
  };
  const arm = (params: Record<string, unknown>) => ({
    'EX-005': { variant: 'B', params, paused: false },
  });

  it('undefined when no arm sets this mode’s band (control, paused, other mode)', () => {
    expect(armBand('drift_duel', settings, {})).toBeUndefined();
    expect(armBand('drift_duel', settings, arm({}))).toBeUndefined();
    expect(
      armBand(
        'drift_duel',
        settings,
        arm({ 'lobby.modes.elimination.mmr_band': 150 }),
      ),
    ).toBeUndefined();
  });

  it('B fields override; unset fields keep the Lobby Config', () => {
    expect(
      armBand(
        'drift_duel',
        settings,
        arm({
          'lobby.modes.drift_duel.mmr_band': 150,
          'lobby.modes.drift_duel.mmr_band_widen': 50,
        }),
      ),
    ).toEqual({ band: 150, widen: 50, widenEveryMs: 30_000, cap: 400 });
    expect(
      armBand(
        'drift_duel',
        settings,
        arm({ 'lobby.modes.drift_duel.mmr_band': 150 }),
      ),
    ).toEqual({ band: 150, widen: 25, widenEveryMs: 30_000, cap: 400 });
    expect(
      armBand(
        'drift_duel',
        settings,
        arm({ 'lobby.modes.drift_duel.mmr_band_cap': 300 }),
      ),
    ).toEqual({ band: 100, widen: 25, widenEveryMs: 30_000, cap: 300 });
  });
});

describe('EV-039 at the search start', () => {
  const svc = (
    assigned: Record<
      string,
      { variant: string; params: object; paused: boolean }
    >,
  ) => {
    const exposed: unknown[][] = [];
    const ab = {
      queueResolver: jest.fn(
        async () =>
          (mode: string, at: Date, user: string, country?: string | null) => {
            expect(mode).toBe('drift_duel');
            expect(at).toEqual(new Date(5));
            expect(user).toBe('u1');
            expect(country).toBe('EG');
            return assigned;
          },
      ),
    };
    const exposures = {
      exposeOnce: jest.fn(async (...a: unknown[]) => {
        exposed.push(a);
        return true;
      }),
    };
    const s = new MatchmakingService(
      ...(Array(11).fill(undefined) as []),
      ab as never,
      exposures as never,
    );
    return { s, exposed };
  };
  const call = (s: MatchmakingService) =>
    (
      s as unknown as {
        exposeQueueTests(
          m: string,
          u: string,
          t: Date,
          c: string | null,
        ): Promise<void>;
      }
    ).exposeQueueTests('drift_duel', 'u1', new Date(5), 'EG');

  it('exposes each unpaused queue arm; a paused test exposes nothing', async () => {
    const live = svc({
      'EX-005': { variant: 'B', params: {}, paused: false },
      'EX-099': { variant: 'A', params: {}, paused: true },
    });
    await call(live.s);
    expect(live.exposed).toEqual([['u1', 'EX-005', 'B']]);
  });
});

describe('EX-005 exclusions at the search start (test / cheat-flagged)', () => {
  const live = { 'EX-005': { variant: 'B', params: {}, paused: false } };
  const svc = (
    assigned: Record<
      string,
      { variant: string; params: object; paused: boolean }
    >,
    user: { isTestAccount?: boolean; storeCountry?: string } | Error,
    flagged: boolean | Error,
    queueLive = true,
  ) => {
    const users = {
      findLeanById: jest.fn(async () => {
        if (user instanceof Error) throw user;
        return user;
      }),
    };
    const exclusions = {
      cheatFlagged: jest.fn(async () => {
        if (flagged instanceof Error) throw flagged;
        return flagged;
      }),
    };
    const resolved: unknown[][] = [];
    // The resolver keeps the Maulik §90 EG + MA fence: other countries get no arm.
    const ab = {
      queueLive: jest.fn(async () => queueLive),
      queueResolver: jest.fn(async () => (...a: unknown[]) => {
        resolved.push(a);
        return a[3] === 'EG' || a[3] === 'MA' ? assigned : {};
      }),
    };
    const deps: unknown[] = Array(14).fill(undefined);
    deps[7] = users;
    deps[11] = ab;
    deps[13] = exclusions;
    const s = new (
      MatchmakingService as unknown as new (
        ...a: unknown[]
      ) => MatchmakingService
    )(...deps);
    const excluded = () =>
      (
        s as unknown as {
          queueTestExcluded(
            m: string,
            u: string,
            t: Date,
          ): Promise<{ excluded: boolean; country: string | null }>;
        }
      ).queueTestExcluded('drift_duel', 'u1', new Date(5));
    return { excluded, users, exclusions, ab, resolved };
  };

  const eg = { storeCountry: 'EG' };

  it('test accounts and cheat-flagged Captains are out; others are in', async () => {
    expect(
      await svc(live, { ...eg, isTestAccount: true }, false).excluded(),
    ).toEqual({ excluded: true, country: 'EG' });
    expect(await svc(live, eg, true).excluded()).toEqual({
      excluded: true,
      country: 'EG',
    });
    expect(
      await svc(
        live,
        { storeCountry: 'MA', isTestAccount: false },
        false,
      ).excluded(),
    ).toEqual({ excluded: false, country: 'MA' });
  });

  it('Maulik §90 EG + MA: the saved store country goes to the resolver and is kept', async () => {
    const t = svc(live, eg, false);
    await t.excluded();
    expect(t.users.findLeanById).toHaveBeenCalledWith('u1', {
      isTestAccount: 1,
      storeCountry: 1,
    });
    expect(t.resolved).toEqual([['drift_duel', new Date(5), 'u1', 'EG']]);
  });

  it('a Captain outside EG / MA (or with no country) gets no arm: not excluded, flags not read', async () => {
    for (const [user, country] of [
      [{ storeCountry: 'SA', isTestAccount: true }, 'SA'],
      [{ isTestAccount: true }, null],
    ] as const) {
      const t = svc(live, user, true);
      expect(await t.excluded()).toEqual({ excluded: false, country });
      expect(t.exclusions.cheatFlagged).not.toHaveBeenCalled();
    }
  });

  it('no live queue test: nothing is read and nobody is excluded', async () => {
    const t = svc(live, { ...eg, isTestAccount: true }, true, false);
    expect(await t.excluded()).toEqual({ excluded: false, country: null });
    expect(t.users.findLeanById).not.toHaveBeenCalled();
    expect(t.ab.queueResolver).not.toHaveBeenCalled();
    expect(t.exclusions.cheatFlagged).not.toHaveBeenCalled();
  });

  it('no unpaused queue arm: nobody is excluded and flags are not read', async () => {
    for (const assigned of [
      {},
      { 'EX-005': { variant: 'B', params: {}, paused: true } },
    ]) {
      const t = svc(assigned, { ...eg, isTestAccount: true }, true);
      expect(await t.excluded()).toEqual({ excluded: false, country: 'EG' });
      expect(t.exclusions.cheatFlagged).not.toHaveBeenCalled();
    }
  });

  it('a read failure excludes (control, no exposure)', async () => {
    expect(await svc(live, new Error('db'), false).excluded()).toEqual({
      excluded: true,
      country: null,
    });
    expect(await svc(live, eg, new Error('db')).excluded()).toEqual({
      excluded: true,
      country: null,
    });
  });
});
