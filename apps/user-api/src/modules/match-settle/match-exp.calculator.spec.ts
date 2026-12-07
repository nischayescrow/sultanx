import { DEFAULT_REWARD_RULES } from '@/modules/score-config/defaults/default-reward-rules';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ExpLineId } from '@/modules/score-config/types/reward-rules.types';
import {
  duelExp,
  duelOutcome,
  eliminationExp,
  matchRc,
  trainingLxp,
} from './match-exp.calculator';

const DUEL = DEFAULT_REWARD_RULES[GameModeCode.DRIFT_DUEL]!;
const ELIM = DEFAULT_REWARD_RULES[GameModeCode.ELIMINATION]!;
const TRAINING = DEFAULT_REWARD_RULES[GameModeCode.TRAINING]!;
const BASE_PAY = 10;

const stats = (points: number, longestS: number, peakKmh: number) => ({
  drift_points: points,
  longest_drift_ms: longestS * 1000,
  peak_drift_speed_dkmh: peakKmh * 10,
});

const lineExp = (lines: { id: ExpLineId; exp: number }[], id: ExpLineId) =>
  lines.find((l) => l.id === id)?.exp;

describe('match EXP + RC (GDD worked examples, Base pay 2026-10-21)', () => {
  describe('Drift Duel › Examples', () => {
    it('A skilled win: 16+10+12+30+10+15 = 93 EXP → 18 + 10 = 28 RC', () => {
      const exp = duelExp({
        rules: DUEL,
        stats: stats(8_000, 38, 158),
        outcome: 'win',
        exit: 'completed',
        streak: 3,
        firstOfDay: true,
      });
      expect(exp.lines.map((l) => l.exp)).toEqual([16, 10, 12, 30, 10, 15]);
      expect(exp.final).toBe(93);
      expect(matchRc(DUEL, exp.final, 'completed', BASE_PAY)).toEqual({
        from_exp: 18,
        base_pay: 10,
        base: 28,
      });
    });

    it('B average loss: 8+6+4+10 = 28 EXP → 5 + 10 = 15 RC', () => {
      const exp = duelExp({
        rules: DUEL,
        stats: stats(4_000, 12, 94),
        outcome: 'loss',
        exit: 'completed',
        streak: 0,
        firstOfDay: false,
      });
      expect(exp.final).toBe(28);
      expect(matchRc(DUEL, exp.final, 'completed', BASE_PAY).base).toBe(15);
    });

    it('C comeback win: 13+16+8+30+5+15 = 87 EXP → 17 + 10 = 27 RC', () => {
      const exp = duelExp({
        rules: DUEL,
        stats: stats(6_500, 52, 137),
        outcome: 'win',
        exit: 'completed',
        streak: 2,
        firstOfDay: true,
      });
      expect(exp.final).toBe(87);
      expect(matchRc(DUEL, exp.final, 'completed', BASE_PAY).base).toBe(27);
    });

    it('disconnect (R14): DP lines only, no Base pay — A stats → 38 EXP, 7 RC', () => {
      const exp = duelExp({
        rules: DUEL,
        stats: stats(8_000, 38, 158),
        outcome: 'loss',
        exit: 'disconnect',
        streak: 0,
        firstOfDay: true,
      });
      expect(exp.lines.map((l) => l.id)).toEqual([
        ExpLineId.DP_01,
        ExpLineId.DP_02,
        ExpLineId.DP_03,
      ]);
      expect(exp.final).toBe(38);
      expect(matchRc(DUEL, exp.final, 'disconnect', BASE_PAY)).toEqual({
        from_exp: 7,
        base_pay: 0,
        base: 7,
      });
    });

    it('quit (R12): EXP so far kept, no Base pay', () => {
      const exp = duelExp({
        rules: DUEL,
        stats: stats(4_000, 12, 94),
        outcome: 'loss',
        exit: 'quit',
        streak: 0,
        firstOfDay: true,
      });
      expect(exp.final).toBe(8 + 6 + 4);
      expect(matchRc(DUEL, exp.final, 'quit', BASE_PAY).base_pay).toBe(0);
    });

    it('draw: MO-01 18, no streak line (a draw is not a win)', () => {
      const exp = duelExp({
        rules: DUEL,
        stats: stats(0, 0, 0),
        outcome: 'draw',
        exit: 'completed',
        streak: 4,
        firstOfDay: false,
      });
      expect(lineExp(exp.lines, ExpLineId.MO_01)).toBe(18);
      expect(lineExp(exp.lines, ExpLineId.MO_02)).toBe(0);
    });

    it('edges: DP-01 max 40, DP-02 4.95 s → 0 / 5.00 s → 3, DP-03 71.9 → 0 / 72.0 → 4, streak 6 → 20', () => {
      const exp = (s: ReturnType<typeof stats>, streak = 0) =>
        duelExp({
          rules: DUEL,
          stats: s,
          outcome: 'win',
          exit: 'completed',
          streak,
          firstOfDay: false,
        }).lines;
      expect(lineExp(exp(stats(30_000, 0, 0)), ExpLineId.DP_01)).toBe(40);
      expect(lineExp(exp(stats(0, 4.95, 0)), ExpLineId.DP_02)).toBe(0);
      expect(lineExp(exp(stats(0, 5, 0)), ExpLineId.DP_02)).toBe(3);
      expect(lineExp(exp(stats(0, 0, 71.9)), ExpLineId.DP_03)).toBe(0);
      expect(lineExp(exp(stats(0, 0, 72)), ExpLineId.DP_03)).toBe(4);
      expect(lineExp(exp(stats(0, 0, 0), 6), ExpLineId.MO_02)).toBe(20);
    });

    it('draw rule (R3): within 0.5 % of the higher score', () => {
      expect(duelOutcome(10_000, 9_950, 50)).toBe('draw');
      expect(duelOutcome(9_950, 10_000, 50)).toBe('draw');
      expect(duelOutcome(10_000, 9_949, 50)).toBe('win');
      expect(duelOutcome(9_949, 10_000, 50)).toBe('loss');
      expect(duelOutcome(0, 0, 50)).toBe('draw');
    });
  });

  describe('Elimination › Examples', () => {
    it('A 1st: 83 × 100 % = 83 EXP → 16 + 10 = 26 RC', () => {
      const exp = eliminationExp({
        rules: ELIM,
        stats: stats(18_000, 45, 173),
        position: 1,
        draw: false,
        exit: 'completed',
        streak: 2,
        firstOfDay: true,
      });
      expect(exp.base).toBe(83);
      expect(exp.final).toBe(83);
      expect(matchRc(ELIM, exp.final, 'completed', BASE_PAY).base).toBe(26);
    });

    it('B 3rd: 30 × 55 % = 16 EXP → 3 + 10 = 13 RC', () => {
      const exp = eliminationExp({
        rules: ELIM,
        stats: stats(9_000, 18, 115),
        position: 3,
        draw: false,
        exit: 'completed',
        streak: 0,
        firstOfDay: false,
      });
      expect(exp.base).toBe(30);
      expect(exp.position_multiplier_pct).toBe(55);
      expect(exp.final).toBe(16);
      expect(matchRc(ELIM, exp.final, 'completed', BASE_PAY).base).toBe(13);
    });

    it('C 5th (eliminated, Exit still completes): 19 × 30 % = 5 EXP → 1 + 10 = 11 RC', () => {
      const exp = eliminationExp({
        rules: ELIM,
        stats: stats(2_800, 8, 65),
        position: 5,
        draw: false,
        exit: 'completed',
        streak: 0,
        firstOfDay: true,
      });
      expect(exp.base).toBe(19);
      expect(exp.final).toBe(5);
      expect(matchRc(ELIM, exp.final, 'completed', BASE_PAY).base).toBe(11);
    });

    it('shared 4th (tie at 3:00): SV 5 × 40 %', () => {
      const exp = eliminationExp({
        rules: ELIM,
        stats: stats(0, 0, 0),
        position: 4,
        draw: false,
        exit: 'completed',
        streak: 0,
        firstOfDay: false,
      });
      expect(lineExp(exp.lines, ExpLineId.SV_01)).toBe(5);
      expect(exp.final).toBe(2);
    });

    it('leaver (R21): DP + SV-01 at the lowest open position × its multiplier, no Base pay', () => {
      const exp = eliminationExp({
        rules: ELIM,
        stats: stats(9_000, 18, 115),
        position: 4,
        draw: false,
        exit: 'quit',
        streak: 0,
        firstOfDay: true,
      });
      expect(exp.lines.map((l) => l.id)).toEqual([
        ExpLineId.DP_01,
        ExpLineId.DP_02,
        ExpLineId.DP_03,
        ExpLineId.SV_01,
      ]);
      expect(exp.final).toBe(Math.floor(((6 + 6 + 8 + 5) * 40) / 100));
      expect(matchRc(ELIM, exp.final, 'quit', BASE_PAY).base_pay).toBe(0);
    });

    it('all tied (R17): everyone 1st (SV 20, 100 %) but no streak line', () => {
      const exp = eliminationExp({
        rules: ELIM,
        stats: stats(0, 0, 0),
        position: 1,
        draw: true,
        exit: 'completed',
        streak: 3,
        firstOfDay: false,
      });
      expect(lineExp(exp.lines, ExpLineId.SV_01)).toBe(20);
      expect(lineExp(exp.lines, ExpLineId.MO_02)).toBe(0);
      expect(exp.final).toBe(20);
    });
  });

  it('Training › Validation: 200 points = 1 LXP, rounded down per session', () => {
    expect(trainingLxp(TRAINING, 6_000)).toBe(30);
    expect(trainingLxp(TRAINING, 18_000)).toBe(90);
    expect(trainingLxp(TRAINING, 60_000)).toBe(300); // the 150 cap is the ledger's
    expect(trainingLxp(TRAINING, 8_000)).toBe(40);
    expect(trainingLxp(TRAINING, 0)).toBe(0);
    expect(trainingLxp(TRAINING, 399)).toBe(1);
  });
});
