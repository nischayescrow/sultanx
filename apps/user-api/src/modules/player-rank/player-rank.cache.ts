/** Localized catalog cache: `playerRank:{rank}:lang:{en|ar}`. */
export function playerRankLangCachePrefix(rank: number): string {
  return `playerRank:${rank}`;
}

/** Player Rank Lang Cache Key (exported helper). */
export function playerRankLangCacheKey(rank: number, lang: string): string {
  return `${playerRankLangCachePrefix(rank)}:lang:${lang}`;
}
