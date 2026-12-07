import type {
  AcAction,
  AcConfidence,
  AcLayer,
  AntiCheatLayersConfig,
} from '@/modules/config/keys/anti-cheat-layers.schema';
import { RuleId, Verdict, worst } from './rules/types';
import type { Finding } from './rules/types';

/**
 * BF34a #12: the detection layer (Anti-Cheat › Detection layers) each rule
 * belongs to. L1 server-authoritative scoring = the server's recount against
 * what the client sent (HUD, summary, samples, peer observations); L2
 * physics / bounds = speed, acceleration, position, clock and telemetry
 * integrity checks; L3 statistical outliers; L4 multi-account / bot signals
 * (repeat-opponent farming). L5 player reports never make a flag (they are
 * ADM-18 cases), so no rule maps to it.
 */
export const RULE_LAYER: Readonly<Record<RuleId, AcLayer>> = {
  [RuleId.CLIENT_DIVERGENCE]: 'L1',
  [RuleId.HUD_DIVERGENCE]: 'L1',
  [RuleId.SUMMARY_DIVERGENCE]: 'L1',
  [RuleId.OBSERVATION_DIVERGENCE]: 'L1',
  [RuleId.MAX_SPEED]: 'L2',
  [RuleId.MAX_ACCEL]: 'L2',
  [RuleId.IMPLIED_COLLISION]: 'L2',
  [RuleId.POS_VEL]: 'L2',
  [RuleId.TIME_DILATION]: 'L2',
  [RuleId.INGEST]: 'L2',
  [RuleId.OUTLIER]: 'L3',
  [RuleId.REPEAT_OPPONENT]: 'L4',
};

export function layerOfRule(rule: string): AcLayer | null {
  return (RULE_LAYER as Record<string, AcLayer>)[rule] ?? null;
}

export interface FlagLayerView {
  /** The layer that decided the flag (its worst finding; ties → lower layer). */
  layer: AcLayer | null;
  /** Every layer with a finding, in order. */
  layers: AcLayer[];
  /** From the `anti_cheat_layers` key; read-only for the reviewer. */
  confidence: AcConfidence | null;
  default_action: AcAction | null;
}

/**
 * Layer, confidence and default action of one flag. The primary layer is the
 * layer of the worst finding (void > hold > review); `reasons` is the
 * fallback when a row has no findings (older rows).
 */
export function classifyFlag(
  flag: { reasons: string[]; findings: Finding[] },
  cfg: AntiCheatLayersConfig,
): FlagLayerView {
  const ranked = new Map<AcLayer, Verdict>();
  const add = (rule: string, verdict: Verdict) => {
    const layer = layerOfRule(rule);
    if (!layer) return;
    ranked.set(layer, worst(ranked.get(layer) ?? Verdict.NONE, verdict));
  };
  for (const f of flag.findings ?? []) add(f.rule, f.verdict);
  if (ranked.size === 0) {
    for (const r of flag.reasons ?? []) add(r, Verdict.REVIEW);
  }
  const layers = [...ranked.keys()].sort();
  let primary: AcLayer | null = null;
  for (const l of layers) {
    if (
      primary === null ||
      worst(ranked.get(primary)!, ranked.get(l)!) !== ranked.get(primary)
    ) {
      primary = l;
    }
  }
  const def = primary ? cfg.layers[primary] : null;
  return {
    layer: primary,
    layers,
    confidence: def?.confidence ?? null,
    default_action: def?.default_action ?? null,
  };
}
