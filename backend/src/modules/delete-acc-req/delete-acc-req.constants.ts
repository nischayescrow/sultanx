/**
 * Legal #3 (Ashish §54 #14, BF28): a deletion request waits a 30-day grace;
 * signing back in within it cancels the request. After it the account is
 * anonymised (never row-deleted: match history and leaderboard entries stay
 * as "Deleted Captain").
 */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;
export const ACCOUNT_DELETION_GRACE_MS =
  ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000;
