import { salePrice } from './discount';

/**
 * M22 ECO-05 wishlist notice (NT-012 push + the in-app card ECO-05e/f/g).
 * Notifications NT-012: daily affordability check, restock on the Re-Drop,
 * not when owned since, at most one wishlist push a week, 72 h life.
 * Ashish M22 Q1: if several triggers hit together, ONE notice, priority
 * on sale → affordable → back in stock; each trigger fires once per cause
 * (`key`): per discount for a sale, per Re-Drop for a restock, per stretch of
 * being affordable (the key clears when the item is out of reach again).
 * Ashish Q6 (2026-11-24): "on sale" = the item's RG price has a Daily Deal or
 * discount (Discount Engine #1: RC prices are never discounted), once per
 * discount per item; RC-only items never get it. The sale card has no
 * progress bar (RG is never earned).
 */
export type WishNoticeKind = 'sale' | 'afford' | 'stock';

export const WISH_NOTICE_PRIORITY: readonly WishNoticeKind[] = [
  'sale',
  'afford',
  'stock',
];

/** NT-012 expiry (Notifications: 72 h, "3 days to get it"). */
export const WISH_NOTICE_TTL_MS = 72 * 60 * 60 * 1000;

export interface WishNoticeCandidate {
  kind: WishNoticeKind;
  code: string;
  name: string;
  /** Once-per-cause key, e.g. `afford:RIM-003`, `stock:RIM-003:RD-02`. */
  key: string;
  /** When the Captain added it (older first on a tie). */
  at: Date;
  have: number;
  /** RC the progress counts against; for a sale, the RG sale price. */
  price: number;
  /** Sale only: the RG list price, the % off, when the discount ends. */
  was?: number;
  pct?: number;
  endsAt?: Date;
}

/** A live discount on the item's RG price (Daily Deal or a sale). */
export interface WishDeal {
  /** Deal id (`DSC-001:<day>` or the sale id): one notice per discount. */
  id: string;
  pct: number;
  endsAt: Date;
}

/** One wishlisted item as the daily check sees it. */
export interface WishItemState {
  code: string;
  name: string;
  at: Date;
  priceRc: number | null;
  priceRg: number | null;
  owned: boolean;
  /** On sale now (not resting, not ended). */
  sellable: boolean;
  /** The live Re-Drop id when the item is back in it, else null. */
  redropId: string | null;
  /** The live RG discount on it, else null. */
  deal: WishDeal | null;
}

/**
 * Triggers for one Captain. `sent` holds keys already used. Returns the
 * candidates and the afford keys to clear (items no longer affordable).
 */
export function wishCandidates(
  items: readonly WishItemState[],
  balance: number,
  sent: ReadonlySet<string>,
): { candidates: WishNoticeCandidate[]; clear: string[] } {
  const candidates: WishNoticeCandidate[] = [];
  const clear: string[] = [];
  const have = Math.max(0, Math.floor(balance));
  for (const i of items) {
    if (i.owned || !i.sellable) continue;
    if (i.deal && i.priceRg !== null && i.priceRc !== null) {
      const key = `sale:${i.code}:${i.deal.id}`;
      if (!sent.has(key))
        candidates.push({
          kind: 'sale',
          code: i.code,
          name: i.name,
          key,
          at: i.at,
          have,
          price: salePrice(i.priceRg, i.deal.pct),
          was: i.priceRg,
          pct: i.deal.pct,
          endsAt: i.deal.endsAt,
        });
    }
    if (i.priceRc === null) continue;
    const affordKey = `afford:${i.code}`;
    if (have >= i.priceRc) {
      if (!sent.has(affordKey))
        candidates.push({
          kind: 'afford',
          code: i.code,
          name: i.name,
          key: affordKey,
          at: i.at,
          have,
          price: i.priceRc,
        });
    } else if (sent.has(affordKey)) {
      clear.push(affordKey);
    }
    if (i.redropId) {
      const key = `stock:${i.code}:${i.redropId}`;
      if (!sent.has(key))
        candidates.push({
          kind: 'stock',
          code: i.code,
          name: i.name,
          key,
          at: i.at,
          have,
          price: i.priceRc,
        });
    }
  }
  return { candidates, clear };
}

/** The one notice to send: highest priority kind, then the oldest wish. */
export function pickNotice(
  candidates: readonly WishNoticeCandidate[],
): WishNoticeCandidate | null {
  let best: WishNoticeCandidate | null = null;
  const rank = (k: WishNoticeKind) => WISH_NOTICE_PRIORITY.indexOf(k);
  for (const c of candidates) {
    if (
      !best ||
      rank(c.kind) < rank(best.kind) ||
      (rank(c.kind) === rank(best.kind) && c.at < best.at)
    )
      best = c;
  }
  return best;
}

/** NT-012 push copy (Notifications Copy; ECO-05e "If affordable" line; ECO-05g). */
export function wishPushCopy(c: WishNoticeCandidate): {
  title: string;
  body: string;
  cta: string;
} {
  const n = (v: number) => v.toLocaleString('en-US');
  if (c.kind === 'sale')
    return {
      title: 'Your wishlist item is on sale',
      body: `${c.name} is ${c.pct}% off in Royal Gold: ${n(c.price)} RG (was ${n(c.was ?? c.price)}). Today only.`,
      cta: 'View Item',
    };
  const body = `${c.name} is available - you have ${n(c.have)} of ${n(c.price)} RC.`;
  return {
    title: 'Your wishlist item is in reach',
    body: c.have >= c.price ? `${body} You can take it home today.` : body,
    cta: 'View Item',
  };
}

/** Max one wishlist push per Riyadh week (Notifications NT-012 exclusion). */
export function canSendThisWeek(
  lastWeekKey: string | null,
  weekKey: string,
): boolean {
  return lastWeekKey !== weekKey;
}
