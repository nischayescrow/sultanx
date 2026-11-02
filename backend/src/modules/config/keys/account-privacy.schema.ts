import * as z from 'zod';

/**
 * `account_privacy` key: the two open legal decisions behind M12. Both start
 * as null = "counsel has not decided"; the server never picks one itself.
 * - `deletion_mode` (OI-019, Legal Rule 3, X.5.3): what account deletion does
 *   to records that outlive the account (wallet ledger, telemetry, reports,
 *   Match History snapshots). 'anonymise' strips identity and keeps the
 *   pseudonymous rows; 'purge' deletes them too. null keeps them untouched.
 * - `viewer_list_default` (OI-020, Profile Rule 17): whether a Captain who
 *   never touched the toggle appears in profile viewer lists. One value for
 *   every Captain: the GDD wants it per market, but the server stores no
 *   market or country yet.
 * ADMIN only, reason required.
 */
export const accountPrivacySchema = z.strictObject({
  deletion_mode: z.enum(['anonymise', 'purge']).nullable(),
  viewer_list_default: z.boolean().nullable(),
});

export type AccountPrivacy = z.infer<typeof accountPrivacySchema>;

export const ACCOUNT_PRIVACY_DEFAULTS: AccountPrivacy = {
  deletion_mode: null,
  viewer_list_default: null,
};
