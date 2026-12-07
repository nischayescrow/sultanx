import * as z from 'zod';
import { localizedText } from './localized-text';

/**
 * The five RC sources the index multiplies, always all of them (BF34b NEW-1,
 * Ashish 2026-11-30 #2: one global multiplier, Tycoon #13; no per-source
 * switch). Cup prizes and login-calendar RC stay outside (H-#28).
 */
export const PROSPERITY_SOURCES = [
  'match',
  'mission',
  'daily_bonus',
  'club_challenge',
  'milestone',
] as const;
export type ProsperitySource = (typeof PROSPERITY_SOURCES)[number];

export const INDEX_MIN = 0.8;
export const INDEX_MAX = 1.25;
export const FINE_TUNE_MIN = 0.9;
export const FINE_TUNE_MAX = 1.1;
/** Launch value (Tycoon_Economy R20: ships at 1.00). */
export const LAUNCH_INDEX = 1;

/** Basis points (1.05 → 10500); the index is stored with at most 4 decimals. */
export function toBp(value: number): number {
  return Math.round(value * 10_000);
}
const atMostFourDecimals = (v: number) =>
  Math.abs(v * 10_000 - Math.round(v * 10_000)) < 1e-6;

/**
 * Ashish 2026-12-01 row 11 (Tycoon #15): the emergency corridor is for an
 * exploit only; any other change waits for the next window (1 Feb 2027 in
 * Season 1). Stored on emergency changes; older changes have none.
 */
export const PROSPERITY_EMERGENCY_CATEGORIES = ['exploit'] as const;

/** `ar` optional until Phase 2 (admin decision 2026-10-22). */
const statement = localizedText(2_000);

/** One Prosperity Index change; the list in the payload is append-only history. */
const indexChange = z.strictObject({
  index: z
    .number()
    .min(INDEX_MIN)
    .max(INDEX_MAX)
    .refine(atMostFourDecimals, 'index has at most 4 decimals'),
  /** ISO instant; a season start unless `emergency`. */
  effective_from: z.iso.datetime(),
  emergency: z.boolean(),
  /** Treasury Statement: mandatory patch-note text for every change (EN; AR from Phase 2). */
  statement,
  /** Emergency corridor only: the disclosure shown with the hotfix. */
  disclosure: statement.nullable(),
  /** Emergency corridor only: why (row 11: `exploit` is the only one). */
  category: z.enum(PROSPERITY_EMERGENCY_CATEGORIES).nullable().optional(),
  /**
   * BF34b #4 (gap G-14): the seasonal Market Review this change comes from
   * (Tycoon #15: changes are decided there). Free text reference, optional.
   */
  market_review_ref: z.string().trim().min(1).max(200).nullable().optional(),
});

const fineTune = z
  .number()
  .min(FINE_TUNE_MIN)
  .max(FINE_TUNE_MAX)
  .refine(atMostFourDecimals, 'fine-tune has at most 4 decimals');

/**
 * `prosperity` key: the Royal Treasury Rate (Lobby_Config Prosperity sheet,
 * Tycoon_Economy R13–R20, Handoff #4). The index in force at time t is the
 * last change with `effective_from` ≤ t, else 1.00. Step, timing and
 * statement rules are enforced by ProsperityService on every activation.
 */
export const prosperitySchema = z.strictObject({
  changes: z.array(indexChange).max(500),
  /** Per-source multipliers, ±10 %, design-review gated. */
  source_fine_tune: z.strictObject({
    match: fineTune,
    mission: fineTune,
    daily_bonus: fineTune,
    club_challenge: fineTune,
    milestone: fineTune,
  }),
  /** Gap G-12: granted = floor(base × index × fine-tune). */
  rounding: z.literal('floor'),
});

export type ProsperityConfig = z.infer<typeof prosperitySchema>;
export type ProsperityChange = ProsperityConfig['changes'][number];

export const PROSPERITY_DEFAULTS: ProsperityConfig = {
  changes: [],
  source_fine_tune: {
    match: 1,
    mission: 1,
    daily_bonus: 1,
    club_challenge: 1,
    milestone: 1,
  },
  rounding: 'floor',
};

/**
 * BF34b NEW-1: stored payloads from before NEW-1 carry the per-source
 * `applies_to` list; the index now always applies to all five sources, so
 * the field is dropped on read.
 */
export function upgradeStoredProsperity(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object' || !('applies_to' in stored)) {
    return stored;
  }
  const rest = { ...(stored as Record<string, unknown>) };
  delete rest.applies_to;
  return rest;
}
