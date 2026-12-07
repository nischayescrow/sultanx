import * as z from 'zod';

/**
 * `account_privacy` key: overrides counsel may set (Legal Open Item 4).
 * null = not overridden, so the GDD default applies (helper below).
 * - `viewer_list_default` (OI-020, Legal Rule 7, Profile Rule 17): whether a
 *   Captain who never touched the toggle appears in profile viewer lists.
 *   GDD default On.
 * - `viewer_list_default_by_market` (BF24, Profile #17, Maulik §77: market =
 *   the Captain's store country, `users.storeCountry`): ISO 3166-1 alpha-2 →
 *   default for that market; it wins over `viewer_list_default`. Optional, so
 *   payloads stored before BF24 stay valid.
 * ADMIN only, reason required.
 */
export const accountPrivacySchema = z.strictObject({
  viewer_list_default: z.boolean().nullable(),
  viewer_list_default_by_market: z
    .record(z.string().regex(/^[A-Z]{2}$/), z.boolean())
    .optional(),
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

/**
 * Legal Rule 7 / Settings Defaults: unset means On (Captains appear). With a
 * store country, that market's override wins (BF24, Profile #17).
 */
export function effectiveViewerListDefault(
  cfg: Pick<AccountPrivacy, 'viewer_list_default'> &
    Partial<Pick<AccountPrivacy, 'viewer_list_default_by_market'>>,
  country?: string | null,
): boolean {
  const market =
    country && cfg.viewer_list_default_by_market
      ? cfg.viewer_list_default_by_market[country.toUpperCase()]
      : undefined;
  return market ?? cfg.viewer_list_default ?? true;
}
