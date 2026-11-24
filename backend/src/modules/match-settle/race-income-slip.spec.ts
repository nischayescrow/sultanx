import { DEFAULT_REWARD_RULES } from '@/modules/score-config/defaults/default-reward-rules';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { applyRate, rateOf } from '@/modules/config/prosperity.service';
import {
  PROSPERITY_DEFAULTS,
  type ProsperityConfig,
} from '@/modules/config/keys/prosperity.schema';
import { duelExp, eliminationExp, matchRc } from './match-exp.calculator';

/**
 * M22 ECO-01 Race Income slip (Tycoon Economy R6 + R13): the slip shows what
 * settle computes. Base pay + floor(EXP ÷ 5) is the base; the Prosperity Index
 * multiplies the whole base at grant time and floors once:
 * RC = floor((floor(EXP ÷ 5) + Base pay) × Index) (canvas 3 Post-P1n note).
 * Cup prizes are outside the Index.
 */
const DUEL = DEFAULT_REWARD_RULES[GameModeCode.DRIFT_DUEL]!;
const ELIM = DEFAULT_REWARD_RULES[GameModeCode.ELIMINATION]!;
const BASE_PAY = 10;
const AT = new Date('2027-02-01T00:00:00Z');

const stats = (points: number, longestS: number, peakKmh: number) => ({
  drift_points: points,
  longest_drift_ms: longestS * 1000,
  peak_drift_speed_dkmh: peakKmh * 10,
});

function withIndex(index: number): ProsperityConfig {
  return {
    ...PROSPERITY_DEFAULTS,
    changes:
      index === 1
        ? []
        : [
            {
              index,
              effective_from: '2027-01-01T00:00:00.000Z',
              emergency: false,
              statement: { en: 'test', ar: '' },
              disclosure: null,
            },
          ],
  } as ProsperityConfig;
}

const duel = (
  s: ReturnType<typeof stats>,
  outcome: 'win' | 'loss',
  streak: number,
  firstOfDay: boolean,
  exit: 'completed' | 'quit' | 'disconnect' = 'completed',
) =>
  duelExp({ rules: DUEL, stats: s, outcome, exit, streak, firstOfDay }).final;

const elim = (
  s: ReturnType<typeof stats>,
  position: number,
  streak: number,
  firstOfDay: boolean,
  exit: 'completed' | 'quit' | 'disconnect' = 'completed',
) =>
  eliminationExp({
    rules: ELIM,
    stats: s,
    position,
    draw: false,
    exit,
    streak,
    firstOfDay,
  }).final;

/** GDD worked examples (Drift Duel / Elimination › Examples, Tycoon Income Portfolio). */
const EXAMPLES: [string, number, typeof DUEL, number][] = [
  ['Duel A win', duel(stats(8_000, 38, 158), 'win', 3, true), DUEL, 28],
  ['Duel B loss', duel(stats(4_000, 12, 94), 'loss', 0, false), DUEL, 15],
  ['Duel C comeback', duel(stats(6_500, 52, 137), 'win', 2, true), DUEL, 27],
  ['Elim A 1st', elim(stats(18_000, 45, 173), 1, 2, true), ELIM, 26],
  ['Elim B 3rd', elim(stats(9_000, 18, 115), 3, 0, false), ELIM, 13],
  ['Elim C 5th', elim(stats(2_800, 8, 65), 5, 0, true), ELIM, 11],
];

describe('M22 ECO-01 Race Income slip', () => {
  describe.each(EXAMPLES)('%s', (_name, exp, rules, rc) => {
    const slip = matchRc(rules, exp, 'completed', BASE_PAY);

    it(`base = floor(EXP ÷ 5) + 10 Base pay = ${rc} RC`, () => {
      expect(slip.from_exp).toBe(Math.floor(exp / 5));
      expect(slip.base_pay).toBe(10);
      expect(slip.base).toBe(rc);
    });

    it('Index 1.00 (launch): granted = base, no Prosperity row', () => {
      const rate = rateOf(withIndex(1), 'match', AT);
      expect(rate.index).toBe(1);
      expect(applyRate(slip.base, rate)).toBe(rc);
    });

    it.each([1.05, 0.95, 1.25, 0.8])(
      'Index %p: granted = floor(base × Index) (one floor, on the total)',
      (index) => {
        const rate = rateOf(withIndex(index), 'match', AT);
        expect(rate.index).toBe(index);
        expect(applyRate(slip.base, rate)).toBe(
          Math.floor(Math.round(slip.base * index * 10_000) / 10_000),
        );
      },
    );
  });

  it('worked numbers at ×1.05: 28→29, 15→15, 27→28, 26→27, 13→13, 11→11', () => {
    const rate = rateOf(withIndex(1.05), 'match', AT);
    expect(
      EXAMPLES.map(([, exp, rules]) =>
        applyRate(matchRc(rules, exp, 'completed', BASE_PAY).base, rate),
      ),
    ).toEqual([29, 15, 28, 27, 13, 11]);
  });

  it.each(['quit', 'disconnect'] as const)(
    'no Base pay on a %s (EXP so far still pays floor(EXP ÷ 5))',
    (exit) => {
      const exp = duel(stats(4_000, 12, 94), 'loss', 0, true, exit);
      expect(matchRc(DUEL, exp, exit, BASE_PAY)).toEqual({
        from_exp: Math.floor(exp / 5),
        base_pay: 0,
        base: Math.floor(exp / 5),
      });
      const e = elim(stats(9_000, 18, 115), 3, 0, false, exit);
      expect(matchRc(ELIM, e, exit, BASE_PAY).base_pay).toBe(0);
    },
  );

  it('Cup prizes are outside the Index (no cup source in applies_to)', () => {
    const cfg = withIndex(1.05);
    expect(cfg.applies_to as string[]).not.toContain('cup');
    // A source outside applies_to always gets ×1.
    const rate = rateOf(
      { ...cfg, applies_to: cfg.applies_to.filter((s) => s !== 'match') },
      'match',
      AT,
    );
    expect(applyRate(28, rate)).toBe(28);
  });
});
