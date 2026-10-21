// Copied from DriftGame backend/src/modules/config/keys/season-calendar.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';

/**
 * `season_calendar` key: first season month (`YYYY-MM`, Asia/Riyadh). Seasons
 * are 2 calendar months. Null until the first season start is decided
 * (P1 plan question Q-6); until then only emergency index changes can be made.
 */
export const seasonCalendarSchema = z.strictObject({
  first_month_key: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'expected YYYY-MM')
    .nullable(),
});

export type SeasonCalendarConfig = z.infer<typeof seasonCalendarSchema>;

export const SEASON_CALENDAR_DEFAULTS: SeasonCalendarConfig = {
  first_month_key: null,
};
