import * as z from 'zod';

/**
 * `account_privacy` key: overrides counsel may set (Legal Open Item 4).
 * null = not overridden, so the GDD default applies (helper below).
 * - `viewer_list_default` (OI-020, Legal Rule 7, Profile Rule 17): whether a
 *   Captain who never touched the toggle appears in profile viewer lists.
 *   GDD default On. One value for every Captain: the GDD wants it per market,
 *   but the server stores no market or country yet.
 * ADMIN only, reason required.
 */
export const accountPrivacySchema = z.strictObject({
  viewer_list_default: z.boolean().nullable(),
});

export type AccountPrivacy = z.infer<typeof accountPrivacySchema>;

export const ACCOUNT_PRIVACY_DEFAULTS: AccountPrivacy = {
  viewer_list_default: null,
};

/**
 * Reads a payload stored before Legal Rule 3 was final: account deletion
 * always anonymises, so the old `deletion_mode` override is dropped.
 */
export function upgradeStoredAccountPrivacy(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const rest = { ...(stored as Record<string, unknown>) };
  delete rest.deletion_mode;
  return rest;
}

/**
 * Legal Rule 3 copy for anonymised Match History and Leaderboard rows. Rows
 * also carry `deleted: true`; clients show their own keyed string and this
 * English text is the fallback for builds that ignore the flag.
 */
export const ANONYMISED_CAPTAIN_NAME = 'Deleted Captain';

/** Legal Rule 7 / Settings Defaults: unset means On (Captains appear). */
export function effectiveViewerListDefault(
  cfg: Pick<AccountPrivacy, 'viewer_list_default'>,
): boolean {
  return cfg.viewer_list_default ?? true;
}
