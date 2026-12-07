export const RANK_CONFIG_ACTIVE_CACHE_KEY = 'rankConfig:active';

export function rankConfigByIdCacheKey(id: string): string {
  return `rankConfig:${id}`;
}

export function rankConfigListCacheKey(limit: number, page: number): string {
  return `rankConfig:all:${limit}:${page}`;
}

export const RANK_CONFIG_LIST_PATTERN = 'rankConfig:all:*';

/** Invalidate all rank-config keys used by the user backend. */
export const RANK_CONFIG_ALL_PATTERN = 'rankConfig:*';
