import type { CatalogItem } from '../../catalog/catalog.data';
import { DAY_MS } from './store-calendar';
import type { StoreContext } from './store-context.service';

/** Why a Store item may not be rested (Surfacing #20). */
export type RestProtection = 'new' | 'earned_edition' | 'live_deal';

/** Plain-words reason, for the refusal and the retro board. */
export const REST_PROTECTION_TEXT: Record<RestProtection, string> = {
  new: 'a new release (inside its protected days)',
  earned_edition: 'an Earned Edition',
  live_deal: 'in a live deal',
};

/**
 * BF68 item 12: the one rule for "this item can't be rested" (Surfacing #20):
 * a release newer than `rest_protect_days`, an Earned Edition, an item in a
 * live deal. Used by the retro candidate list (flag), the Friday-retro board
 * (reason) and the rest call itself (refusal), so the three never disagree.
 * Works for any store item code, also one outside the Car / Souk pools.
 */
export function restProtection(
  ctx: Pick<StoreContext, 'now' | 'cfg' | 'rel' | 'earned' | 'deals'>,
  code: string,
  item?: Pick<CatalogItem, 'earnedEdition'> | null,
): RestProtection | null {
  const releasedAt = ctx.rel.releasedAt(code)?.getTime() ?? 0;
  if (
    ctx.now.getTime() - releasedAt <
    ctx.cfg.surfacing.rest_protect_days * DAY_MS
  )
    return 'new';
  if (item?.earnedEdition || ctx.earned.has(code)) return 'earned_edition';
  if (ctx.deals.has(code)) return 'live_deal';
  return null;
}

/** The protected codes of a list, with their reason; empty when none is protected. */
export function protectedAmong(
  ctx: Parameters<typeof restProtection>[0],
  codes: readonly string[],
  itemOf: (code: string) => Pick<CatalogItem, 'earnedEdition'> | undefined,
): { code: string; reason: RestProtection }[] {
  const out: { code: string; reason: RestProtection }[] = [];
  for (const code of new Set(codes)) {
    const reason = restProtection(ctx, code, itemOf(code));
    if (reason) out.push({ code, reason });
  }
  return out;
}
