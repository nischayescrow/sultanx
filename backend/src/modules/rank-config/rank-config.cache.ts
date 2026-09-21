export const RANK_CONFIG_ACTIVE_CACHE_KEY = 'rankConfig:active';

/** Rank Config By Id Cache Key (exported helper). */
export function rankConfigByIdCacheKey(id: string): string {
  return `rankConfig:${id}`;
}

/** Rank Config List Cache Key (exported helper). */
export function rankConfigListCacheKey(limit: number, page: number): string {
  return `rankConfig:all:${limit}:${page}`;
}

export const RANK_CONFIG_LIST_PATTERN = 'rankConfig:all:*';
