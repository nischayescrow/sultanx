import {
  ANTI_CHEAT_LAYERS_DEFAULTS,
  antiCheatLayersSchema,
} from './anti-cheat-layers.schema';
import { CONFIG_REGISTRY } from './registry';

describe('anti_cheat_layers (BF34a NEW-8, reply note 15)', () => {
  it('defaults are valid and match reply note 15', () => {
    expect(
      antiCheatLayersSchema.safeParse(ANTI_CHEAT_LAYERS_DEFAULTS).success,
    ).toBe(true);
    const l = ANTI_CHEAT_LAYERS_DEFAULTS.layers;
    expect(l.L2).toEqual({ default_action: 'void', confidence: 'medium' });
    expect(l.L3).toEqual({ default_action: 'review', confidence: 'low' });
    expect(l.L4.default_action).toBe('review');
    expect(l.L5.default_action).toBe('review');
  });

  it('does not invent values the GDD does not state (null = not set)', () => {
    const l = ANTI_CHEAT_LAYERS_DEFAULTS.layers;
    expect(l.L1).toEqual({ default_action: null, confidence: null });
    expect(l.L4.confidence).toBeNull();
    expect(l.L5.confidence).toBeNull();
  });

  it('L5 Player reports never auto-ban', () => {
    for (const action of ['suspend', 'reclaim']) {
      const bad = structuredClone(ANTI_CHEAT_LAYERS_DEFAULTS);
      (bad.layers.L5 as { default_action: string }).default_action = action;
      const res = antiCheatLayersSchema.safeParse(bad);
      expect(res.success).toBe(false);
    }
  });

  it('rejects unknown layers, actions and confidences', () => {
    const extra = structuredClone(ANTI_CHEAT_LAYERS_DEFAULTS) as Record<
      string,
      unknown
    >;
    (extra.layers as Record<string, unknown>).L6 = {
      default_action: null,
      confidence: null,
    };
    expect(antiCheatLayersSchema.safeParse(extra).success).toBe(false);
    const badConf = structuredClone(ANTI_CHEAT_LAYERS_DEFAULTS);
    (badConf.layers.L2 as { confidence: string }).confidence = 'certain';
    expect(antiCheatLayersSchema.safeParse(badConf).success).toBe(false);
    const badAct = structuredClone(ANTI_CHEAT_LAYERS_DEFAULTS);
    (badAct.layers.L2 as { default_action: string }).default_action = 'ban';
    expect(antiCheatLayersSchema.safeParse(badAct).success).toBe(false);
  });

  it('is registered ADMIN-only with a required reason', () => {
    const key = CONFIG_REGISTRY.anti_cheat_layers;
    expect(key.defaults).toBe(ANTI_CHEAT_LAYERS_DEFAULTS);
    expect(key.editors).toEqual([]);
    expect(key.reasonRequired).toBe(true);
  });
});
