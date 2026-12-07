import * as z from 'zod';

const emblemId = z.string().regex(/^CEM-\d{3}$/, 'expected CEM-###');

/** Default emblem every Crew owns from creation (Crew System R13). */
export const CREW_DEFAULT_EMBLEM = 'CEM-001';

const crewSeason = z.strictObject({
  /** `season_calendar` id (= `seasonId` on the crew season score). */
  season_id: z.number().int().min(1),
  /** Season theme shown as '<theme> · Tier I–V'. */
  theme: z.string().trim().min(1).max(40),
  /** Tier I–V emblem IDs for this season, lowest tier first. */
  tier_emblems: z.array(emblemId).length(5),
});

/**
 * `crew` key (Crew System R11, R13): qualified-member rule for the crew score,
 * the five season tier thresholds, and each season's theme + tier emblem IDs
 * (Art delivers a new set every season). An emblem ID is used once in the
 * whole key and never by the default Rukn emblem.
 */
export const crewSchema = z.strictObject({
  score: z.strictObject({
    /** A member qualifies after this many ranked matches this season (R11). */
    min_member_matches: z.number().int().min(1).max(1000),
  }),
  /** Season crew score that unlocks Tier I–V (R13; provisional until the crew sim). */
  tier_thresholds: z
    .array(z.number().int().min(1))
    .length(5)
    .refine((t) => t.every((v, i) => i === 0 || v > t[i - 1]), {
      message: 'tier thresholds must rise from Tier I to Tier V',
    }),
  seasons: z.array(crewSeason).superRefine((seasons, ctx) => {
    const ids = new Set<number>();
    const emblems = new Map<string, number>();
    seasons.forEach((season, i) => {
      if (ids.has(season.season_id)) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'season_id'],
          message: `season ${season.season_id} is listed twice`,
        });
      }
      ids.add(season.season_id);
      season.tier_emblems.forEach((id, tier) => {
        const first = emblems.get(id);
        if (id === CREW_DEFAULT_EMBLEM) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'tier_emblems', tier],
            message: `${CREW_DEFAULT_EMBLEM} is the default Rukn emblem`,
          });
        } else if (first !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'tier_emblems', tier],
            message: `${id} is already an emblem of season ${first}`,
          });
        } else {
          emblems.set(id, season.season_id);
        }
      });
    });
  }),
});

export type CrewConfigKey = z.infer<typeof crewSchema>;

export const CREW_DEFAULTS: CrewConfigKey = {
  score: { min_member_matches: 5 },
  tier_thresholds: [500, 1500, 3000, 5000, 7500],
  seasons: [],
};

/** `CEM-007` → 7 (the numeric `emblemId` clients already use). */
export function crewEmblemNumber(id: string): number {
  return Number(id.slice(4));
}
