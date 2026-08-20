/** Temporary single season used until multi-season / battle-pass rolls out. */
export const TEMP_SEASON_ID = 1;

/** Far-future end so RankXP can be tested without season rollover. */
export const TEMP_SEASON_END_DATE = new Date('2099-12-31T23:59:59.000Z');

export const TEMP_SEASON_NAME = {
  en: 'Season I (Temp)',
  ar: 'الموسم الأول (مؤقت)',
} as const;
