// Copied from DriftGame backend/src/modules/config/keys/prosperity.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';

/** RC sources the index applies to (gap G-12 default; Cup prizes excluded, H-#28). */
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

const statement = z.strictObject({
  en: z.string().trim().min(1).max(2_000),
  ar: z.string().trim().min(1).max(2_000),
});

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
  /** Treasury Statement: mandatory patch-note text for every change (AR + EN). */
  statement,
  /** Emergency corridor only: the disclosure shown with the hotfix. */
  disclosure: statement.nullable(),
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
  /** Gap G-12: which RC sources the index multiplies. */
  applies_to: z.array(z.enum(PROSPERITY_SOURCES)),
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
  applies_to: [...PROSPERITY_SOURCES],
  rounding: 'floor',
};
