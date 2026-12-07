import mongoose, { Types } from 'mongoose';
import { NotFoundException } from '@nestjs/common';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { DEFAULT_REWARD_RULES } from './defaults/default-reward-rules';
import { rewardRulesErrors } from './reward-rules.validation';
import { ScoreConfigSchema } from './schemas/score-config.schema';
import { ScoreConfigService } from './score-config.service';
import type { ExpBand, RewardRulesV2 } from './types/reward-rules.types';

type Migration = {
  RULES: Record<string, unknown>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261019100000-scoreConfigV2.js') as Migration;

/**
 * Transcribed by hand from docs/gdd_txt (Drift_Duel_Scoring, Elimination_Scoring,
 * Training_Mode, Drift_Club) plus Handoff §5 (#9 draw 0.5 %, #10 club) and the
 * P1 plan gap defaults. Units: DP-02 ms, DP-03 0.1 km/h.
 */
const GDD_FIXTURE = {
  duel: {
    // DP-01 "1 EXP per 500 pts, max 40"
    dp01: { points_per_exp: 500, max_exp: 40 },
    // DP-02 "0–5s 0 · 5–10s 3 · 10–20s 6 · 20–40s 10 · 40–60s 16 · 60s+ 20"
    dp02: [
      [0, 0],
      [5, 3],
      [10, 6],
      [20, 10],
      [40, 16],
      [60, 20],
    ],
    // DP-03 "<72 0 · 72–108 4 · 108–144 8 · 144–180 12 · 180+ 15"
    dp03: [
      [0, 0],
      [72, 4],
      [108, 8],
      [144, 12],
      [180, 15],
    ],
    // MO-01 "Win 30 · Draw 18 · Loss 10"; Rule 3 / H-#9 "within 0.5%"
    mo01: { win: 30, draw: 18, loss: 10, draw_tolerance_bp: 50 },
    // MO-02 "2 = +5 · 3 = +10 · 4 = +15 · 5+ = +20"
    mo02: [
      [2, 5],
      [3, 10],
      [4, 15],
      [5, 20],
    ],
    // EB-01 "+15 EXP, once per day"; Rule 7 "RC = final match EXP ÷ 5"
    eb01: 15,
    rc_divisor: 5,
  },
  elimination: {
    // DP-01 "1 EXP per 1,500 pts, max 30"
    dp01: { points_per_exp: 1500, max_exp: 30 },
    // SV-01 "5th 0 · 4th 5 · 3rd 10 · 2nd 15 · 1st 20"
    sv01: [20, 15, 10, 5, 0],
    // MO-02 "2 = +8 · 3 = +14 · 4+ = +20"
    mo02: [
      [2, 8],
      [3, 14],
      [4, 20],
    ],
    // Positions sheet "100% · 75% · 55% · 40% · 30%"
    multiplier: [100, 75, 55, 40, 30],
    eb01: 15,
    rc_divisor: 5,
  },
  // TR-R8 "200 drift points = 1 LXP", TR-R9 "150 LXP per day"
  training: { points_per_lxp: 200, daily_cap_lxp: 150 },
  // DC-R17 "3 / 2 / 1 RC", DC-R9 "30 RC per player per day", H-#10 "≥2 human players"
  club: { prizes_rc: [3, 2, 1], daily_cap_rc: 30, min_humans: 2 },
};

const bands = (rows: number[][], scale: number): ExpBand[] =>
  rows.map(([from, exp]) => ({ from: from * scale, exp }));
const tiers = (rows: number[][]) =>
  rows.map(([min_wins, exp]) => ({ min_wins, exp }));

const duel = DEFAULT_REWARD_RULES[GameModeCode.DRIFT_DUEL]!;
const elim = DEFAULT_REWARD_RULES[GameModeCode.ELIMINATION]!;

/** Test-only EXP sum, to check the tables reproduce the GDD worked examples. */
function bandExp(table: ExpBand[], value: number): number {
  return [...table].reverse().find((b) => value >= b.from)!.exp;
}
function streakExp(rules: RewardRulesV2, wins: number): number {
  return (
    [...rules.mo02_tiers!].reverse().find((t) => wins >= t.min_wins)?.exp ?? 0
  );
}
function baseExp(
  rules: RewardRulesV2,
  s: {
    pts: number;
    longestMs: number;
    peakDkmh: number;
    streak: number;
    first: boolean;
  },
): number {
  return (
    Math.min(
      Math.floor(s.pts / rules.dp01!.points_per_exp),
      rules.dp01!.max_exp,
    ) +
    bandExp(rules.dp02_bands!, s.longestMs) +
    bandExp(rules.dp03_bands!, s.peakDkmh) +
    streakExp(rules, s.streak) +
    (s.first ? rules.eb01_exp! : 0)
  );
}

describe('Reward rules v2 defaults', () => {
  it('Drift Duel equals the GDD tables', () => {
    expect(duel.dp01).toEqual(GDD_FIXTURE.duel.dp01);
    expect(duel.dp02_bands).toEqual(bands(GDD_FIXTURE.duel.dp02, 1000));
    expect(duel.dp03_bands).toEqual(bands(GDD_FIXTURE.duel.dp03, 10));
    expect(duel.mo01).toEqual(GDD_FIXTURE.duel.mo01);
    expect(duel.mo02_tiers).toEqual(tiers(GDD_FIXTURE.duel.mo02));
    expect(duel.eb01_exp).toBe(GDD_FIXTURE.duel.eb01);
    expect(duel.rc_divisor).toBe(GDD_FIXTURE.duel.rc_divisor);
    expect(duel.sv01).toBeUndefined();
    expect(duel.position_multiplier_pct).toBeUndefined();
  });

  it('Elimination equals the GDD tables', () => {
    expect(elim.dp01).toEqual(GDD_FIXTURE.elimination.dp01);
    expect(elim.dp02_bands).toEqual(bands(GDD_FIXTURE.duel.dp02, 1000));
    expect(elim.dp03_bands).toEqual(bands(GDD_FIXTURE.duel.dp03, 10));
    expect(elim.sv01).toEqual(GDD_FIXTURE.elimination.sv01);
    expect(elim.mo02_tiers).toEqual(tiers(GDD_FIXTURE.elimination.mo02));
    expect(elim.position_multiplier_pct).toEqual(
      GDD_FIXTURE.elimination.multiplier,
    );
    expect(elim.eb01_exp).toBe(GDD_FIXTURE.elimination.eb01);
    expect(elim.rc_divisor).toBe(GDD_FIXTURE.elimination.rc_divisor);
    expect(elim.mo01).toBeUndefined();
  });

  it('Training and Drift Club equal the GDD tables', () => {
    expect(DEFAULT_REWARD_RULES[GameModeCode.TRAINING]!.training).toMatchObject(
      GDD_FIXTURE.training,
    );
    expect(DEFAULT_REWARD_RULES[GameModeCode.DRIFT_CLUB]!.club).toMatchObject(
      GDD_FIXTURE.club,
    );
  });

  it.each([
    // DD-Ex A/B/C: base = DP lines + streak + EB-01, plus MO-01.
    [
      'DD A',
      duel,
      { pts: 8000, longestMs: 38000, peakDkmh: 1580, streak: 3, first: true },
      30,
      93,
      18,
    ],
    [
      'DD B',
      duel,
      { pts: 4000, longestMs: 12000, peakDkmh: 940, streak: 0, first: false },
      10,
      28,
      5,
    ],
    [
      'DD C',
      duel,
      { pts: 6500, longestMs: 52000, peakDkmh: 1370, streak: 2, first: true },
      30,
      87,
      17,
    ],
  ])('reproduces worked example %s', (_name, rules, stats, mo01, exp, rc) => {
    const total = baseExp(rules, stats) + mo01;
    expect(total).toBe(exp);
    expect(Math.floor(total / rules.rc_divisor!)).toBe(rc);
  });

  it.each([
    // EL-Ex A/B/C: (DP lines + SV-01 + streak + EB-01) × position %, floor.
    [
      'EL A',
      { pts: 18000, longestMs: 45000, peakDkmh: 1730, streak: 2, first: true },
      1,
      83,
      16,
    ],
    [
      'EL B',
      { pts: 9000, longestMs: 18000, peakDkmh: 1150, streak: 0, first: false },
      3,
      16,
      3,
    ],
    [
      'EL C',
      { pts: 2800, longestMs: 8000, peakDkmh: 650, streak: 0, first: true },
      5,
      5,
      1,
    ],
  ])('reproduces worked example %s', (_name, stats, position, exp, rc) => {
    const base = baseExp(elim, stats) + elim.sv01![position - 1];
    const final = Math.floor(
      (base * elim.position_multiplier_pct![position - 1]) / 100,
    );
    expect(final).toBe(exp);
    expect(Math.floor(final / elim.rc_divisor!)).toBe(rc);
  });

  it('every default passes validation', () => {
    for (const rules of Object.values(DEFAULT_REWARD_RULES)) {
      expect(rewardRulesErrors(rules)).toEqual([]);
    }
  });
});

describe('Reward rules v2 validation', () => {
  it('rejects a position multiplier above 100 %', async () => {
    const rules = { ...elim, position_multiplier_pct: [101, 75, 55, 40, 30] };
    expect(rewardRulesErrors(rules)).toContain(
      'position_multiplier_pct[0] must be 0–100 %',
    );

    const Model = mongoose.model('ScoreConfigRulesProbe', ScoreConfigSchema);
    await expect(
      new Model({ gameMode: new Types.ObjectId(), rules }).validate(),
    ).rejects.toThrow('0–100 %');
    await expect(
      new Model({ gameMode: new Types.ObjectId(), rules: elim }).validate(),
    ).resolves.toBeUndefined();
  });

  it('rejects bands that do not start at 0 or do not increase', () => {
    expect(
      rewardRulesErrors({ ...duel, dp02_bands: [{ from: 1, exp: 0 }] }),
    ).toContain('dp02_bands must start at 0');
    expect(
      rewardRulesErrors({
        ...duel,
        dp03_bands: [
          { from: 0, exp: 0 },
          { from: 0, exp: 4 },
        ],
      }),
    ).toContain('dp03_bands[1].from must increase');
  });
});

describe('scoreConfigV2 migration', () => {
  it('seeds exactly the TypeScript defaults', () => {
    expect(JSON.parse(JSON.stringify(migration.RULES))).toEqual(
      JSON.parse(JSON.stringify(DEFAULT_REWARD_RULES)),
    );
  });

  function fakeDb() {
    const modes = [
      { _id: 'm-duel', code: 'drift_duel' },
      { _id: 'm-elim', code: 'elimination' },
    ];
    const configs: Array<Record<string, unknown>> = [
      { _id: 1, gameMode: 'm-duel', status: 'active' },
      { _id: 2, gameMode: 'm-duel', status: 'inactive' },
      {
        _id: 3,
        gameMode: 'm-elim',
        status: 'active',
        rules: { v: 2, mode: 'custom' },
      },
    ];
    const matches = (
      doc: Record<string, unknown>,
      filter: Record<string, unknown>,
    ) =>
      Object.entries(filter).every(([k, v]) => {
        if (v && typeof v === 'object' && '$exists' in v) {
          return k in doc === (v as { $exists: boolean }).$exists;
        }
        if (k.includes('.')) {
          const [a, b] = k.split('.');
          return (doc[a] as Record<string, unknown> | undefined)?.[b] === v;
        }
        return doc[k] === v;
      });
    const db = {
      collection: (name: string) =>
        name === 'gameModes'
          ? {
              findOne: async (f: { code: string }) =>
                modes.find((m) => m.code === f.code) ?? null,
            }
          : {
              updateMany: async (
                filter: Record<string, unknown>,
                update: {
                  $set?: Record<string, unknown>;
                  $unset?: Record<string, unknown>;
                },
              ) => {
                for (const doc of configs.filter((d) => matches(d, filter))) {
                  Object.assign(doc, update.$set ?? {});
                  for (const k of Object.keys(update.$unset ?? {}))
                    delete doc[k];
                }
              },
            },
    };
    return { db, configs };
  }

  it('sets rules on the active row only, is idempotent and reversible', async () => {
    const { db, configs } = fakeDb();
    await migration.up(db);
    const afterFirst = JSON.stringify(configs);
    await migration.up(db);

    expect(JSON.stringify(configs)).toBe(afterFirst);
    expect(configs[0].rules).toEqual(migration.RULES.drift_duel);
    expect(configs[1].rules).toBeUndefined();
    expect(configs[2].rules).toEqual({ v: 2, mode: 'custom' });

    await migration.down(db);
    expect(configs[0].rules).toBeUndefined();
    expect(configs[2].rules).toEqual({ v: 2, mode: 'custom' });
  });
});

describe('ScoreConfigService.getRewardRules', () => {
  const custom: RewardRulesV2 = { ...duel, eb01_exp: 12 };
  function serviceWith(rules: RewardRulesV2 | null | 'missing') {
    const repo = {
      findActiveByMode: jest.fn(async () =>
        rules === 'missing'
          ? null
          : {
              gameMode: new Types.ObjectId(),
              version: 1,
              status: 'active',
              rules: rules ?? undefined,
              inputCaps: {},
            },
      ),
    };
    const redis = { get: jest.fn().mockResolvedValue(null), set: jest.fn() };
    return new ScoreConfigService(repo as never, redis as never, {} as never);
  }
  const modeId = new Types.ObjectId().toString();

  it('uses the active row rules when present', async () => {
    await expect(
      serviceWith(custom).getRewardRules(GameModeCode.DRIFT_DUEL, modeId),
    ).resolves.toEqual(custom);
  });

  it('falls back to the GDD defaults for pre-v2 rows, missing rows or another mode', async () => {
    await expect(
      serviceWith(null).getRewardRules(GameModeCode.DRIFT_DUEL, modeId),
    ).resolves.toEqual(duel);
    await expect(
      serviceWith('missing').getRewardRules(GameModeCode.ELIMINATION, modeId),
    ).resolves.toEqual(elim);
    await expect(
      serviceWith(custom).getRewardRules(GameModeCode.ELIMINATION, modeId),
    ).resolves.toEqual(elim);
  });

  it('404s for a mode with no rules', async () => {
    await expect(
      serviceWith(null).getRewardRules(GameModeCode.ROYAL_CHASE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
