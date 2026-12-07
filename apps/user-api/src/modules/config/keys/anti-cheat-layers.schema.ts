import * as z from 'zod';

/**
 * BF34a NEW-8 (Ashish admin audit #12, board-notes reply 15): each anti-cheat
 * detection layer (Anti-Cheat › Detection layers 6–10) has a fixed default
 * action and confidence, set here. The reviewer picks each case's outcome
 * (ADM-19b) but never sets the confidence. The default is shown read-only as
 * "Default (config)"; it never changes how flags are made or settled.
 *
 * Confidence follows Anti-Cheat › Enforcement: Low = statistical flag →
 * human review (#11); Medium = isolated confirmed bounds violation → match
 * voided (#12); High = repeated violations / hack signature / confirmed
 * farming → suspension (#13). Null = the GDD does not state it for that
 * layer yet (shown as "not set"; question to Ashish).
 */
export const AC_LAYERS = ['L1', 'L2', 'L3', 'L4', 'L5'] as const;
export type AcLayer = (typeof AC_LAYERS)[number];

export const AC_CONFIDENCES = ['low', 'medium', 'high'] as const;
export type AcConfidence = (typeof AC_CONFIDENCES)[number];

/** ADM-19b enforcement options (No action / Void the match / Suspend / Reclaim). */
export const AC_ACTIONS = ['review', 'void', 'suspend', 'reclaim'] as const;
export type AcAction = (typeof AC_ACTIONS)[number];

/** GDD layer names (Anti-Cheat › Detection layers). */
export const AC_LAYER_NAMES: Readonly<Record<AcLayer, string>> = {
  L1: 'Server-authoritative scoring',
  L2: 'Physics / bounds validation',
  L3: 'Statistical outliers',
  L4: 'Multi-account / bot signals',
  L5: 'Player reports',
};

const layerDefault = z.strictObject({
  /** Null = not set (the GDD gives no default for this layer yet). */
  default_action: z.enum(AC_ACTIONS).nullable(),
  confidence: z.enum(AC_CONFIDENCES).nullable(),
});
export type AcLayerDefault = z.infer<typeof layerDefault>;

export const antiCheatLayersSchema = z
  .strictObject({
    layers: z.strictObject({
      L1: layerDefault,
      L2: layerDefault,
      L3: layerDefault,
      L4: layerDefault,
      L5: layerDefault,
    }),
  })
  .superRefine((cfg, ctx) => {
    // Player reports never auto-ban (reply note 15): a person reviews them.
    const l5 = cfg.layers.L5.default_action;
    if (l5 === 'suspend' || l5 === 'reclaim') {
      ctx.addIssue({
        code: 'custom',
        path: ['layers', 'L5', 'default_action'],
        message: 'L5 Player reports go to human review (no auto-ban)',
      });
    }
  });

export type AntiCheatLayersConfig = z.infer<typeof antiCheatLayersSchema>;

/**
 * Reply note 15 defaults: L2 Bounds → Void match; L3 Outlier, L4
 * Multi-account / bot, L5 Player reports → Review (no auto-ban). Confidence:
 * L2 Medium (Enforcement #12 "isolated confirmed bounds violation"), L3 Low
 * (#11 "statistical flag only"). L1 (no default in the reply) and the L4 / L5
 * confidence are not stated: null until Ashish sets them.
 */
export const ANTI_CHEAT_LAYERS_DEFAULTS: AntiCheatLayersConfig = {
  layers: {
    L1: { default_action: null, confidence: null },
    L2: { default_action: 'void', confidence: 'medium' },
    L3: { default_action: 'review', confidence: 'low' },
    L4: { default_action: 'review', confidence: null },
    L5: { default_action: 'review', confidence: null },
  },
};
