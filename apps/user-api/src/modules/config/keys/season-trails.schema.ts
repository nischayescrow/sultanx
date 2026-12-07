import * as z from 'zod';

const trailId = z.string().regex(/^TRL-\d{3}$/, 'expected TRL-###');

/** Rank tints that earn a season trail (Saqr and above; Salik gets none). */
export const SEASON_TRAIL_TINTS = [
  'saqr',
  'fursan',
  'ameer',
  'malik',
  'sultan_x',
] as const;
export type SeasonTrailTint = (typeof SEASON_TRAIL_TINTS)[number];

const seasonTrails = z.strictObject({
  /** `season_calendar` id (= `seasonId` on the rank state). */
  season_id: z.number().int().min(1),
  /** That season's Drift Trail per highest rank reached: 4 tints + the Sultan X base design. */
  trails: z.strictObject({
    saqr: trailId,
    fursan: trailId,
    ameer: trailId,
    malik: trailId,
    sultan_x: trailId,
  }),
});

/**
 * `season_trails` key (Rank Rewards R4, MF5): the season-end Drift Trail IDs
 * live-ops assigns for each season (1 base + 4 tints, from its Season Theme
 * Kit). Granted at season end by the highest rank reached. A trail is one
 * design per season and never re-issued, so every id appears once in the
 * whole key. Seasons whose grant has started are locked (guard in
 * `SeasonTrailService`).
 */
export const seasonTrailsSchema = z.strictObject({
  seasons: z.array(seasonTrails).superRefine((seasons, ctx) => {
    const ids = new Set<number>();
    const trails = new Map<string, number>();
    seasons.forEach((season, i) => {
      if (ids.has(season.season_id)) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'season_id'],
          message: `season ${season.season_id} is listed twice`,
        });
      }
      ids.add(season.season_id);
      for (const tint of SEASON_TRAIL_TINTS) {
        const id = season.trails[tint];
        const first = trails.get(id);
        if (first !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'trails', tint],
            message: `${id} is already a trail of season ${first}; a season trail is never re-issued`,
          });
        } else {
          trails.set(id, season.season_id);
        }
      }
    });
  }),
});

export type SeasonTrailsConfig = z.infer<typeof seasonTrailsSchema>;
export type SeasonTrailsEntry = SeasonTrailsConfig['seasons'][number];

/** No season has trail IDs yet (Rank Rewards Open Item 1: Smit · Live Ops). */
export const SEASON_TRAILS_DEFAULTS: SeasonTrailsConfig = { seasons: [] };
