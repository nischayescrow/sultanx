import * as z from 'zod';
import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';

/** Bronze, Silver, Gold, Platinum, Royal (Achievements › Achievements sheet). */
export const ACH_TIER_NAMES = [
  'bronze',
  'silver',
  'gold',
  'platinum',
  'royal',
] as const;
export type AchTierName = (typeof ACH_TIER_NAMES)[number];

/**
 * Title frame per tier (Achievements R1): Bronze–Platinum use the shared tier
 * plates (bronze, silver, gold, amethyst); every Royal title has its own
 * animated frame in the same Title slot, same category and IDs.
 */
export const ACH_TIER_PLATES = [
  'bronze',
  'silver',
  'gold',
  'amethyst',
  'animated',
] as const;

const achId = z.string().regex(/^ACH-\d{3}$/, 'expected ACH-###');
const titleId = z.string().regex(/^TTL-\d{3}$/, 'expected TTL-###');

const achDef = z.strictObject({
  id: achId,
  /** Progress counter on the achievement-progress document. */
  task_key: z.enum(AchievementTaskKey),
  mode: z.enum(['drift_duel', 'elimination', 'drift_club']),
  /** Lifetime totals for Bronze / Silver / Gold / Platinum / Royal, rising. */
  thresholds: z
    .array(z.number().int().min(1).max(1_000_000_000))
    .length(5)
    .refine(
      (t) => t.every((value, i) => i === 0 || value > t[i - 1]),
      'thresholds rise Bronze → Royal',
    ),
  /** The Player Title of each tier, Bronze → Royal. */
  titles: z.array(titleId).length(5),
});

/**
 * `ach_defs` key (MF5): the 7 lifetime achievements × 5 tiers. Each tier
 * grants its Player Title + `economy.ach_tier_rc` RC (Achievements R2).
 * Thresholds are config (ADM-46); titles and the counting rules change only
 * in the GDD. `counting_scope` records Achievements R3/R6 for the match
 * settle that counts progress (G01): Auto Rooms only, Drift Club public rooms
 * count, Custom Rooms (private Drift Club rooms included) never count; Drift
 * Duel, Elimination and Drift Club only.
 */
export const achDefsSchema = z.strictObject({
  counting_scope: z.strictObject({
    rooms: z.literal('auto_rooms'),
    drift_club_public_rooms: z.literal(true),
    custom_rooms: z.literal(false),
    modes: z.tuple([
      z.literal('drift_duel'),
      z.literal('elimination'),
      z.literal('drift_club'),
    ]),
  }),
  achievements: z
    .array(achDef)
    .min(1)
    .superRefine((defs, ctx) => {
      const seen = { id: new Set<string>(), task: new Set<string>() };
      const titles = new Set<string>();
      defs.forEach((def, i) => {
        if (seen.id.has(def.id)) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'id'],
            message: `${def.id} is listed twice`,
          });
        }
        seen.id.add(def.id);
        if (seen.task.has(def.task_key)) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'task_key'],
            message: `${def.task_key} is used by two achievements`,
          });
        }
        seen.task.add(def.task_key);
        def.titles.forEach((title, t) => {
          if (titles.has(title)) {
            ctx.addIssue({
              code: 'custom',
              path: [i, 'titles', t],
              message: `${title} is granted by two tiers`,
            });
          }
          titles.add(title);
        });
      });
    }),
});

export type AchDefsConfig = z.infer<typeof achDefsSchema>;
export type AchDef = AchDefsConfig['achievements'][number];

const titles = (first: number) =>
  Array.from(
    { length: 5 },
    (_, i) => `TTL-${String(first + i).padStart(3, '0')}`,
  );

/** Achievements › Achievements + Titles sheets (GDD 2026-10-24). */
export const ACH_DEFS_DEFAULTS: AchDefsConfig = {
  counting_scope: {
    rooms: 'auto_rooms',
    drift_club_public_rooms: true,
    custom_rooms: false,
    modes: ['drift_duel', 'elimination', 'drift_club'],
  },
  achievements: [
    {
      id: 'ACH-001',
      task_key: AchievementTaskKey.WIN_DUELS,
      mode: 'drift_duel',
      thresholds: [1, 10, 50, 200, 500],
      titles: titles(14),
    },
    {
      id: 'ACH-002',
      task_key: AchievementTaskKey.WIN_IN_ROW,
      mode: 'drift_duel',
      thresholds: [2, 3, 5, 7, 10],
      titles: titles(19),
    },
    {
      id: 'ACH-003',
      task_key: AchievementTaskKey.WIN_ELIMINATION,
      mode: 'elimination',
      thresholds: [1, 4, 10, 30, 80],
      titles: titles(24),
    },
    {
      id: 'ACH-004',
      task_key: AchievementTaskKey.STAY_TOP_2,
      mode: 'elimination',
      thresholds: [1, 5, 15, 60, 150],
      titles: titles(29),
    },
    {
      id: 'ACH-005',
      task_key: AchievementTaskKey.PHOTO_SNAPS,
      mode: 'drift_club',
      thresholds: [10, 50, 100, 200, 500],
      titles: titles(34),
    },
    {
      id: 'ACH-006',
      task_key: AchievementTaskKey.WIN_MICRO_CHALLENGES,
      mode: 'drift_club',
      thresholds: [1, 10, 50, 200, 500],
      titles: titles(39),
    },
    {
      id: 'ACH-007',
      task_key: AchievementTaskKey.DRIFT_POINTS,
      mode: 'drift_club',
      thresholds: [100_000, 500_000, 1_000_000, 2_000_000, 5_000_000],
      titles: titles(44),
    },
  ],
};
