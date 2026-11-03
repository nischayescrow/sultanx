/**
 * M12 error codes on `/auth/link/provider` and `/auth/unlink/provider`
 * (Authentication Rules 9-10, SET-10a/b). Messages keep their old text so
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
} as const;

export type AuthLinkCode = (typeof AuthLinkCode)[keyof typeof AuthLinkCode];
