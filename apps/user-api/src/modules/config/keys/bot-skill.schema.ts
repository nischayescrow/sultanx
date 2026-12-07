import * as z from 'zod';
import { RANK_NAMES, type RankName } from './rank.schema';

/** A [low, high] range; low ≤ high. */
function range(min: number, max: number, unit: string) {
  return z
    .tuple([z.number().min(min).max(max), z.number().min(min).max(max)])
    .refine(([lo, hi]) => lo <= hi, {
      message: `expected [low, high] ${unit} with low ≤ high`,
    });
}

/**
 * One rank band's driving envelope for the server-authored bot trace: a drift
 * lasts `drift_s`, at a speed in `kmh` and an angle in `deg`; the car
 * straightens for `gap_s` between drifts (angle 5°, no points). It sets how a
 * bot drives, never how points are scored (the canonical scorer scores the
 * trace like any player's).
 */
export const botProfileSchema = z.strictObject({
  kmh: range(0, 400, 'km/h'),
  deg: range(0, 180, 'degrees'),
  drift_s: range(0.5, 120, 'seconds'),
  gap_s: range(0.1, 60, 'seconds'),
});

export type BotProfile = z.infer<typeof botProfileSchema>;

/**
 * `bot_skill` key (Game Modes #40; BF8): bot driving skill per rank band, in
 * server config (engineering), tuned so a bot plays like a Captain of that
 * rank. A bot is shown at the human Captain's rank (#36) and drives that
 * rank's envelope. Matches pin the version they started with (snapshot).
 */
export const botSkillSchema = z.strictObject(
  Object.fromEntries(RANK_NAMES.map((r) => [r, botProfileSchema])) as Record<
    RankName,
    typeof botProfileSchema
  >,
);

export type BotSkillConfig = z.infer<typeof botSkillSchema>;

/**
 * Engineering starting values (the G01 bot envelopes; the GDD gives no
 * table): Ashish tunes them from soft-launch data.
 */
export const BOT_SKILL_DEFAULTS: BotSkillConfig = {
  salik: { kmh: [45, 90], deg: [25, 65], drift_s: [2, 6], gap_s: [2, 4] },
  saqr: { kmh: [55, 110], deg: [35, 75], drift_s: [3, 8], gap_s: [2, 3] },
  fursan: { kmh: [65, 130], deg: [45, 85], drift_s: [4, 10], gap_s: [1, 3] },
  ameer: { kmh: [80, 150], deg: [55, 95], drift_s: [5, 14], gap_s: [1, 2] },
  malik: { kmh: [95, 170], deg: [65, 100], drift_s: [6, 18], gap_s: [1, 2] },
  sultan_x: {
    kmh: [110, 190],
    deg: [75, 100],
    drift_s: [8, 24],
    gap_s: [1, 2],
  },
};
