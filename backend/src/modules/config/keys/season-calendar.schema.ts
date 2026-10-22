import * as z from 'zod';
import { monthsBetween } from '@/modules/clock/clock.util';
import { localizedText } from './localized-text';

const seasonDef = z.strictObject({
  /** Season number; equals the 1-based position in the list (= `seasonId`). */
  id: z.number().int().min(1),
  /** First calendar month of the season (`YYYY-MM`, Asia/Riyadh). */
  start: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'expected YYYY-MM'),
  /** Length in whole calendar months. */
  months: z.number().int().min(1).max(12),
  /** Monthly Battle Passes in the season. */
  passes: z.number().int().min(1).max(12),
  /** Display name, e.g. "Ramadan season" (ADM-41); `ar` optional. Unset = none. */
  name: localizedText(60).nullable().optional(),
});

/**
 * `season_calendar` key (B8): the season list, in order and back to back.
 * Season 1 (soft launch, Dec 2026) is 1 month with 1 pass; the Ramadan season
 * (Jan–Feb 2027) is the first full season, 2 months with 2 passes (Rank
 * Algorithm overview #3). After the last listed season the clock repeats the
 * last season's length, so add seasons before the list runs out.
 */
export const seasonCalendarSchema = z.strictObject({
  seasons: z
    .array(seasonDef)
    .min(1)
    .superRefine((seasons, ctx) => {
      seasons.forEach((season, i) => {
        if (season.id !== i + 1) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'id'],
            message: `season ids run 1, 2, 3…; expected ${i + 1}`,
          });
        }
        if (season.passes > season.months) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'passes'],
            message: 'at most one Battle Pass per month',
          });
        }
        const prev = seasons[i - 1];
        if (prev && monthsBetween(prev.start, season.start) !== prev.months) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'start'],
            message: `season ${season.id} must start right after season ${prev.id}`,
          });
        }
      });
    }),
});

export type SeasonCalendarConfig = z.infer<typeof seasonCalendarSchema>;
export type SeasonDef = SeasonCalendarConfig['seasons'][number];

export const SEASON_CALENDAR_DEFAULTS: SeasonCalendarConfig = {
  seasons: [
    { id: 1, start: '2026-12', months: 1, passes: 1 },
    { id: 2, start: '2027-01', months: 2, passes: 2 },
  ],
};
