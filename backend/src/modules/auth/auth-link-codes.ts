/**
 * M12 error codes on `/auth/link/provider` and `/auth/unlink/provider`
 * (Authentication Rules 9-10, SET-10a/b; Rule 15 rate limit, MF10). Messages keep their old text so
 * clients that match on "already linked" keep working.
 */
export const AuthLinkCode = {
  /** The provider identity belongs to another account; no auto merge. */
  LINK_CONFLICT: 'LINK_CONFLICT',
  /** This account already has a provider of this type. */
  PROVIDER_ALREADY_LINKED: 'PROVIDER_ALREADY_LINKED',
  /** Unlinking would leave the account with no sign-in method. */
  UNLINK_BLOCKED: 'UNLINK_BLOCKED',
  /** The provider type is not linked (or not active) on this account. */
  PROVIDER_NOT_LINKED: 'PROVIDER_NOT_LINKED',
  /** Over 5 link / unlink actions this hour (Authentication Rule 15). */
  LINK_RATE_LIMITED: 'LINK_RATE_LIMITED',
} as const;

/**
 * Authentication Rule 15: max 5 link or unlink actions per hour per account,
 * one shared limit; failed attempts count. The window starts at the first
 * action of the hour.
 */
export const LINK_CHANGES_PER_HOUR = 5;
export const LINK_CHANGES_WINDOW_S = 60 * 60;
export const LINK_RATE_LIMITED_MESSAGE =
  'Too many sign-in changes. Try again in an hour.';
export const linkChangesKey = (userId: string) => `auth:link-changes:${userId}`;

export type AuthLinkCode = (typeof AuthLinkCode)[keyof typeof AuthLinkCode];
