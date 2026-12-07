import { ANTI_CHEAT_LAYERS_DEFAULTS } from '@/modules/config/keys/anti-cheat-layers.schema';
import { classifyFlag, layerOfRule, RULE_LAYER } from './anti-cheat-layers';
import { RuleId, Verdict } from './rules/types';
import type { Finding } from './rules/types';

const f = (rule: RuleId, verdict: Verdict): Finding => ({
  rule,
  verdict,
  detail: '',
});

describe('anti-cheat layers (BF34a #12)', () => {
  it('maps every rule to a layer; none to L5 (reports are ADM-18 cases)', () => {
    for (const rule of Object.values(RuleId)) {
      expect(RULE_LAYER[rule]).toMatch(/^L[1-4]$/);
    }
    expect(layerOfRule('max_speed')).toBe('L2');
    expect(layerOfRule('outlier')).toBe('L3');
    expect(layerOfRule('repeat_opponent')).toBe('L4');
    expect(layerOfRule('observation_divergence')).toBe('L1');
    expect(layerOfRule('unknown_rule')).toBeNull();
  });

  it('a bounds violation is L2: Void, medium confidence', () => {
    const v = classifyFlag(
      { reasons: ['max_speed'], findings: [f(RuleId.MAX_SPEED, Verdict.VOID)] },
      ANTI_CHEAT_LAYERS_DEFAULTS,
    );
    expect(v).toEqual({
      layer: 'L2',
      layers: ['L2'],
      confidence: 'medium',
      default_action: 'void',
    });
  });

  it('the worst finding picks the layer; ties go to the lower layer', () => {
    const v = classifyFlag(
      {
        reasons: [],
        findings: [
          f(RuleId.OUTLIER, Verdict.REVIEW),
          f(RuleId.IMPLIED_COLLISION, Verdict.HOLD),
        ],
      },
      ANTI_CHEAT_LAYERS_DEFAULTS,
    );
    expect(v.layer).toBe('L2');
    expect(v.layers).toEqual(['L2', 'L3']);
    const tie = classifyFlag(
      {
        reasons: [],
        findings: [
          f(RuleId.REPEAT_OPPONENT, Verdict.REVIEW),
          f(RuleId.OUTLIER, Verdict.REVIEW),
        ],
      },
      ANTI_CHEAT_LAYERS_DEFAULTS,
    );
    expect(tie.layer).toBe('L3');
    expect(tie.default_action).toBe('review');
    expect(tie.confidence).toBe('low');
  });

  it('falls back to reasons; L4 confidence stays unset; nothing known → null', () => {
    const v = classifyFlag(
      { reasons: ['repeat_opponent'], findings: [] },
      ANTI_CHEAT_LAYERS_DEFAULTS,
    );
    expect(v).toEqual({
      layer: 'L4',
      layers: ['L4'],
      confidence: null,
      default_action: 'review',
    });
    expect(
      classifyFlag({ reasons: ['x'], findings: [] }, ANTI_CHEAT_LAYERS_DEFAULTS),
    ).toEqual({ layer: null, layers: [], confidence: null, default_action: null });
  });
});
