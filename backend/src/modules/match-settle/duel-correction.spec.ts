import {
  DEFAULT_DRIFT_DUEL_RANK_XP,
  DEFAULT_LOW_RANK_CUSHION,
  DEFAULT_RANK_INPUT_CAPS,
  DEFAULT_RANK_LADDER,
} from '@/modules/rank-config/defaults/default-rank-config';
import { DEFAULT_REWARD_RULES } from '@/modules/score-config/defaults/default-reward-rules';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { duelWinAgainstZero, type DuelWinInput } from './duel-correction';

/**
 * BF73 (Rank Algorithm #29): the other Captain of a Drift Duel as a win
 * against 0. The paid loss is the GDD worked example B (4,000 points, 12 s,
 * 94 km/h: 8 + 6 + 4 + 10 = 28 EXP, 5 + 10 = 15 RC).
 */
const { FURSAN, AMEER, SAQR } = PlayerRankNo;
const CONFIG = {
  ladder: DEFAULT_RANK_LADDER,
  driftDuel: DEFAULT_DRIFT_DUEL_RANK_XP,
  inputCaps: DEFAULT_RANK_INPUT_CAPS,
  lowRankCushion: DEFAULT_LOW_RANK_CUSHION,
} as never;

const place = (rank: string, sub_tier: number, rank_xp: number) => ({
  rank,
  sub_tier,
  rank_xp,
});
const lossRxp = (rank_xp: number, floor = 0) => ({
  lines: [
    { id: 'BASE', rxp: -15 },
    { id: 'DP', rxp: -8 },
    { id: 'SINGLE_DRIFT', rxp: 2 },
    ...(floor ? [{ id: 'FLOOR', rxp: floor }] : []),
  ],
  total: -21,
  before: place('fursan', 1, rank_xp),
  after: place('fursan', 1, rank_xp - 21 + floor),
  promoted: null,
});

function paid(
  over: {
    outcome?: 'win' | 'loss' | 'draw';
    streakAfter?: number;
    rxp?: object | null;
  } = {},
) {
  const outcome = over.outcome ?? 'loss';
  const position = outcome === 'loss' ? 2 : 1;
  return {
    outcome,
    position,
    streakAfter: over.streakAfter ?? 0,
    result: {
      outcome,
      position,
      stats: {
        drift_points: 4_000,
        longest_drift_ms: 12_000,
        peak_drift_speed_dkmh: 940,
        best_single_drift: 0,
      },
      exp: {
        lines: [
          { id: 'DP-01', input: 4_000, exp: 8 },
          { id: 'DP-02', input: 12_000, exp: 6 },
          { id: 'DP-03', input: 940, exp: 4 },
          { id: 'MO-01', input: outcome, exp: 10 },
          { id: 'MO-02', input: 0, exp: 0 },
          { id: 'EB-01', input: false, exp: 0 },
        ],
        base: 28,
        position_multiplier_pct: 100,
        final: 28,
      },
      rc: {
        base: 15,
        from_exp: 5,
        base_pay: 10,
        from_exp_paid: 5,
        base_pay_paid: 10,
        prosperity_index: 1,
        granted: 15,
      },
      lxp: { base: 28, multiplier: 1, granted: 28 },
      rxp: over.rxp === undefined ? lossRxp(100) : over.rxp,
      standings: [
        { slot: 0, drift_points: 8_000, position: 1 },
        { slot: 1, drift_points: 4_000, position: 2 },
      ],
    },
  };
}
const plan = (
  settlement: ReturnType<typeof paid>,
  over: Partial<DuelWinInput> = {},
) =>
  duelWinAgainstZero({
    settlement: settlement as never,
    slot: 1,
    voidedSlot: 0,
    streakBefore: 2,
    rules: DEFAULT_REWARD_RULES.drift_duel!,
    rankConfig: CONFIG,
    opponentRank: FURSAN,
    ...over,
  });

describe('duelWinAgainstZero (BF73, Rank Algorithm #29)', () => {
  it('a loss becomes a win: win and streak EXP, the RC of that EXP, the same LXP', () => {
    const p = plan(paid())!;
    // 8 + 6 + 4 + 30 + 10 (third win in a row) = 58 EXP → 11 + 10 = 21 RC
    expect(p.result.exp.final).toBe(58);
    expect(p.result.exp.lines.map((l) => l.exp)).toEqual([8, 6, 4, 30, 10, 0]);
    expect(p.result.rc).toMatchObject({
      base: 21,
      from_exp: 11,
      base_pay: 10,
      from_exp_paid: 11,
      granted: 21,
    });
    expect(p.result.lxp).toMatchObject({ base: 58, granted: 58 });
    expect(p.add).toMatchObject({ exp: 30, rc: 6, lxp: 30 });
    expect(p.rcBase).toBe(6);
    expect(p.streakAfter).toBe(3);
  });

  it('the first match of the day bonus stays as it was paid', () => {
    const s = paid();
    s.result.exp.lines[5].exp = 15;
    s.result.exp.final = 43;
    expect(plan(s)!.result.exp.final).toBe(73);
  });

  it('a draw becomes a win; its streak goes one up', () => {
    const s = paid({ outcome: 'draw', streakAfter: 1 });
    s.result.exp.lines[3].exp = 18;
    s.result.exp.final = 36;
    const p = plan(s, { streakBefore: 1 })!;
    expect(p.result.exp.final).toBe(8 + 6 + 4 + 30 + 5);
    expect(p.streakAfter).toBe(2);
  });

  it('RC and LXP use the Prosperity Index and the boost the match was paid with', () => {
    const s = paid();
    Object.assign(s.result.rc, {
      prosperity_index: 1.2,
      from_exp_paid: 6, // floor(5 × 1.2)
      base_pay_paid: 12,
      granted: 18,
    });
    Object.assign(s.result.lxp, { multiplier: 1.2, granted: 33 });
    const p = plan(s)!;
    // floor(11 × 1.2) = 13 less 6; floor(58 × 1.2) = 69 less 33
    expect(p.add).toMatchObject({ rc: 7, lxp: 36 });
    expect(p.result.rc.granted).toBe(25);
    expect(p.result.lxp.granted).toBe(69);
  });

  it('a result stored before the RC lines were split reads the same', () => {
    const s = paid();
    s.result.rc = { base: 15, prosperity_index: 1, granted: 15 } as never;
    expect(plan(s)!.add.rc).toBe(6);
  });

  it('RXP: win, +10 for points against 0, the streak; own drift and speed lines stay', () => {
    const p = plan(paid())!;
    expect(p.result.rxp).toMatchObject({
      lines: [
        { id: 'BASE', rxp: 25 },
        { id: 'DP', rxp: 10 },
        { id: 'SINGLE_DRIFT', rxp: 2 },
        { id: 'STREAK', rxp: 10 },
      ],
      total: 47,
      before: { rank: 'fursan', sub_tier: 1, rank_xp: 100 },
      after: { rank: 'fursan', sub_tier: 1, rank_xp: 147 },
      promoted: null,
    });
    expect(p.add).toMatchObject({ rxp: 68, board: 68 }); // −21 → +47
  });

  it('the opponent’s rank at the match start counts for the win', () => {
    const higher = plan(paid(), { opponentRank: AMEER })!;
    const lower = plan(paid(), { opponentRank: SAQR })!;
    expect(higher.result.rxp!.total).toBe(52); // 25 × 1.2 = 30
    expect(lower.result.rxp!.total).toBe(43); // 25 × 0.85 = 21
  });

  it('a loss the rank floor absorbed is not given back a second time', () => {
    const p = plan(paid({ rxp: lossRxp(5, 16) }))!;
    expect(p.result.rxp!.after).toMatchObject({ rank_xp: 52 });
    // 0 → 52, and the board had lost only 5
    expect(p.add).toMatchObject({ rxp: 52, board: 52 });
  });

  it('a full rank-up starts at 0, so only that much is added', () => {
    const p = plan(
      paid({
        rxp: {
          ...lossRxp(0),
          before: place('fursan', 3, 740),
          after: place('fursan', 3, 719),
        },
      }),
    )!;
    expect(p.result.rxp).toMatchObject({
      after: { rank: 'ameer', sub_tier: 1, rank_xp: 0 },
      promoted: 'full_rank',
    });
    expect(p.add).toMatchObject({ rxp: 31, board: 68 });
  });

  it('unranked: no RXP', () => {
    const p = plan(paid({ rxp: null }))!;
    expect(p.result.rxp).toBeNull();
    expect(p.add).toMatchObject({ rc: 6, rxp: 0, board: 0 });
  });

  it('the standings show the win against 0', () => {
    expect(plan(paid())!.result).toMatchObject({
      outcome: 'win',
      position: 1,
      standings: [
        { slot: 0, drift_points: 0, position: 2 },
        { slot: 1, drift_points: 4_000, position: 1 },
      ],
    });
  });

  describe('a Captain who had already won', () => {
    const win = (dp: number) => ({
      lines: [
        { id: 'BASE', rxp: 25 },
        ...(dp ? [{ id: 'DP', rxp: dp }] : []),
        { id: 'STREAK', rxp: 5 },
      ],
      total: 30 + dp,
      before: place('fursan', 1, 100),
      after: place('fursan', 1, 130 + dp),
      promoted: null,
    });

    it('gets only the points bonus against 0', () => {
      const s = paid({ outcome: 'win', streakAfter: 2, rxp: win(6) });
      const p = plan(s)!;
      expect(p.add).toEqual({ exp: 0, rc: 0, lxp: 0, rxp: 4, board: 4 });
      expect(p.streakAfter).toBe(2);
      expect(p.result.exp).toEqual(s.result.exp);
      expect(p.result.rxp!.lines).toEqual([
        { id: 'BASE', rxp: 25 },
        { id: 'DP', rxp: 10 },
        { id: 'STREAK', rxp: 5 },
      ]);
    });

    it('nothing is missing when that bonus was already full', () => {
      const s = paid({ outcome: 'win', streakAfter: 2, rxp: win(10) });
      expect(plan(s)).toBeNull();
    });
  });
});
