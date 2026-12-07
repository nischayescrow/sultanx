/** Page size used when the request gives no usable paging (and the max). */
export const USER_SEARCH_DEFAULT_LIMIT = 100;
/** Deepest page served: 100 pages × 100 rows. */
export const USER_SEARCH_MAX_PAGE = 100;

/**
 * Bounds `GET /user/search` paging (P0.2.7.4). Missing, non-integer or
 * < 1 values fall back to page 1 × 100, as before; the shipped Unity client
 * sends `limit=20}` (URL typo), which has always meant that. Large values
 * are capped instead of reaching Mongo.
 */
export function userSearchPaging(
  limit: unknown,
  page: unknown,
): { limit: number; page: number } {
  const l = Number(limit);
  const p = Number(page);
  if (!Number.isInteger(l) || !Number.isInteger(p) || l < 1 || p < 1) {
    return { limit: USER_SEARCH_DEFAULT_LIMIT, page: 1 };
  }
  return {
    limit: Math.min(l, USER_SEARCH_DEFAULT_LIMIT),
    page: Math.min(p, USER_SEARCH_MAX_PAGE),
  };
}
