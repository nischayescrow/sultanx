/**
 * Crown auction rules (Number Plate Economy #13–#16, #31; M20), pure so the
 * GDD worked examples run as unit tests.
 *
 * Max bid: each Captain's max is held in escrow; the system bids for them
 * up to it. The leader is the highest max (the earlier max wins a tie); the
 * price is one step above the second-highest max, capped by the leader's
 * max. A single bidder pays the reserve (the opening bid: Crown 1,000 RG,
 * 2-digit 500 RG); with equal maxes the earlier max wins and pays that
 * amount (#14, Ashish via Maulik §77 BF29).
 */

export interface MaxEntry {
  userId: string;
  max: number;
  setAt: Date;
}

export interface Standing {
  leaderId: string | null;
  leaderMax: number;
  price: number;
}

export function rank<T extends MaxEntry>(entries: readonly T[]): T[] {
  return [...entries]
    .filter((e) => e.max > 0)
    .sort(
      (a, b) =>
        b.max - a.max ||
        new Date(a.setAt).getTime() - new Date(b.setAt).getTime(),
    );
}

export function standing(
  entries: readonly MaxEntry[],
  opening: number,
  step: number,
): Standing {
  const [top, second] = rank(entries);
  if (!top) return { leaderId: null, leaderMax: 0, price: 0 };
  if (!second)
    return { leaderId: top.userId, leaderMax: top.max, price: opening };
  return {
    leaderId: top.userId,
    leaderMax: top.max,
    price: Math.min(top.max, second.max + step),
  };
}

/** The lowest bid that counts now: the opening bid, else price + one step. */
export function nextMinBid(
  price: number,
  hasLeader: boolean,
  opening: number,
  step: number,
): number {
  return hasLeader ? price + step : opening;
}

export type BidRejection =
  'BID_NOT_WHOLE' | 'BID_OFF_STEP' | 'BID_TOO_LOW' | 'MAX_NOT_RAISED';

/**
 * Checks a Captain's new max: whole RG, on the step grid from the opening
 * bid, at least the next minimum; the leader may only raise their own max.
 */
export function checkMax(input: {
  max: number;
  ownMax: number;
  isLeader: boolean;
  price: number;
  hasLeader: boolean;
  opening: number;
  step: number;
}): BidRejection | null {
  const { max, ownMax, isLeader, price, hasLeader, opening, step } = input;
  if (!Number.isInteger(max) || max <= 0) return 'BID_NOT_WHOLE';
  if (max < opening) return 'BID_TOO_LOW';
  if ((max - opening) % step !== 0) return 'BID_OFF_STEP';
  if (isLeader) return max > ownMax ? null : 'MAX_NOT_RAISED';
  if (max < nextMinBid(price, hasLeader, opening, step)) return 'BID_TOO_LOW';
  if (max <= ownMax) return 'MAX_NOT_RAISED';
  return null;
}

/**
 * Anti-snipe (#15): a bid inside the last window pushes the close back by
 * the extension (+2 min by default). Null when the bid is earlier.
 */
export function antiSnipe(
  endsAt: Date,
  now: Date,
  extensionMs: number,
): Date | null {
  const end = new Date(endsAt).getTime();
  if (end - now.getTime() > extensionMs) return null;
  return new Date(end + extensionMs);
}

/** The week (Monday 00:00 GST, UTC+4) a 2-digit batch counts against (#31). */
export function gstWeekStart(at: Date): Date {
  const gst = new Date(at.getTime() + 4 * 3600_000);
  const day = (gst.getUTCDay() + 6) % 7; // Monday = 0
  const start = Date.UTC(
    gst.getUTCFullYear(),
    gst.getUTCMonth(),
    gst.getUTCDate() - day,
  );
  return new Date(start - 4 * 3600_000);
}

export type AuctionKind = 'crown' | 'two_digit';

/**
 * #10 the Crown list, as the app labels it (STO-24 / 25 / 26): 1-digit,
 * 2-digit (leading zeros count), code A repeated digits (A 1111 … A 9999),
 * A 786 (the Ramadan headline, Live Events), other headline numbers
 * (A 0001, A 0007, A 1000, live-ops additions) and names (KING, SULTAN).
 */
export type CrownKind =
  'single' | 'two_digit' | 'quad' | 'ramadan' | 'headline' | 'name';

export function crownKindOf(code: string, number: string): CrownKind {
  const n = (number ?? '').trim();
  if (!/^\d+$/.test(n)) return 'name';
  if (n.length === 1) return 'single';
  if (n.length === 2) return 'two_digit';
  if (n === '786') return 'ramadan';
  if (code === 'A' && /^([1-9])\1{3}$/.test(n)) return 'quad';
  return 'headline';
}

/**
 * #31: a 2-digit number (10–99) runs under the 2-digit batch rules, except
 * code A 10–99, which are headline plates on the Crown rules. Everything
 * else on the Crown list runs on the Crown rules.
 */
export function auctionKindOf(code: string, number: string): AuctionKind {
  return /^\d{2}$/.test(number) && number[0] !== '0' && code !== 'A'
    ? 'two_digit'
    : 'crown';
}
