import { BOT_PROFILES } from '@/modules/bot/bot-trace';
import { BOT_SKILL_DEFAULTS, botSkillSchema } from './bot-skill.schema';
import { RANK_NAMES } from './rank.schema';
import { CONFIG_REGISTRY } from './registry';

describe('bot_skill config key (Game Modes #40, BF8)', () => {
  it('is registered as engineering server config with every rank band', () => {
    const def = CONFIG_REGISTRY.bot_skill;
    expect(def.defaults).toBe(BOT_SKILL_DEFAULTS);
    expect(def.editors).toEqual([]);
    expect(def.reasonRequired).toBe(true);
    expect(botSkillSchema.safeParse(BOT_SKILL_DEFAULTS).success).toBe(true);
    expect(Object.keys(BOT_SKILL_DEFAULTS).sort()).toEqual(
      [...RANK_NAMES].sort(),
    );
  });

  it('keeps the G01 envelopes as the defaults (the trace fallback is the same table)', () => {
    expect(BOT_PROFILES).toBe(BOT_SKILL_DEFAULTS);
    expect(BOT_SKILL_DEFAULTS.saqr).toEqual({
      kmh: [55, 110],
      deg: [35, 75],
      drift_s: [3, 8],
      gap_s: [2, 3],
    });
  });

  it('rejects a reversed range, an out-of-range value, a missing band or an extra field', () => {
    const bad = (patch: (c: any) => void) => {
      const c: any = structuredClone(BOT_SKILL_DEFAULTS);
      patch(c);
      return botSkillSchema.safeParse(c).success;
    };
    expect(bad((c) => (c.malik.kmh = [170, 95]))).toBe(false);
    expect(bad((c) => (c.malik.deg = [10, 200]))).toBe(false);
    expect(bad((c) => (c.malik.gap_s = [0, 2]))).toBe(false);
    expect(bad((c) => delete c.sultan_x)).toBe(false);
    expect(bad((c) => (c.malik.points = 5))).toBe(false);
    expect(bad((c) => (c.legend = c.malik))).toBe(false);
    expect(bad((c) => (c.salik.kmh = [60, 60]))).toBe(true);
  });
});
