/** Localized catalog cache: `playerRank:{rank}:lang:{en|ar}`. */
export function playerRankLangCachePrefix(rank: number): string {
  return `playerRank:${rank}`;
}

export function playerRankLangCacheKey(rank: number, lang: string): string {
  return `${playerRankLangCachePrefix(rank)}:lang:${lang}`;
}
