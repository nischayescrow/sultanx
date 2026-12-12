/**
 * M22 ECO-04 / ECO-05 wishlist progress (Tycoon Economy R9): how far an item is
 * at the Captain's ECO-04 rate (wallet/income-rate.ts: own 7-day average, else
 * economy.regular_rc_per_day; Tycoon #9, Maulik §54).
 * Server-computed; the app only shows it.
 * - ready   : balance ≥ the RC price ("You can take it home today");
 * - away    : about ceil(to_go ÷ RC a day) days ("About N days away at your
 *             income", or "at a typical income" on the regular basis);
 * - resting : in the Archive ("Resting in the Archive · Back when it is re-dropped");
 * - rg_only : no RC price (the Wishlist tracks Royal Coins items only).
 */
export type WishState = 'ready' | 'away' | 'resting' | 'rg_only';

export interface WishEta {
  state: WishState;
  /** The Captain's RC balance (the "1,300 of 2,500 RC" line). */
  have: number;
  /** RC price; null = Royal Gold only. */
  price: number | null;
  /** RC still needed (0 when ready). */
  to_go: number;
  /** Days away at `per_day`; 0 when ready, null when resting or RG only. */
  eta_days: number | null;
}

export function wishEta(
  priceRc: number | null,
  have: number,
  perDay: number,
  resting: boolean,
): WishEta {
  const bal = Math.max(0, Math.floor(have));
  if (priceRc === null)
    return {
      state: 'rg_only',
      have: bal,
      price: null,
      to_go: 0,
      eta_days: null,
    };
  const toGo = Math.max(0, priceRc - bal);
  if (resting)
    return {
      state: 'resting',
      have: bal,
      price: priceRc,
      to_go: toGo,
      eta_days: null,
    };
  if (toGo === 0)
    return { state: 'ready', have: bal, price: priceRc, to_go: 0, eta_days: 0 };
  return {
    state: 'away',
    have: bal,
    price: priceRc,
    to_go: toGo,
    eta_days: Math.ceil(toGo / Math.max(1, perDay)),
  };
}

/**
 * BF53 TC-476 (Tycoon Economy #9, ECO-05d): only an item with a Royal Coins
 * price can be added to the Wishlist; a Royal Gold-only item can't. Removing
 * always works (a row wished before its RC price went stays removable).
 */
export function canWish(priceRc: number | null | undefined): boolean {
  return typeof priceRc === 'number';
}

const STATE_ORDER: Record<WishState, number> = {
  ready: 0,
  away: 1,
  rg_only: 2,
  resting: 3,
};

/** "Soonest first": ready, then fewest days away, then RG only, then resting; ties by the time added. */
export function soonestFirst(
  a: { wish: WishEta; at: Date },
  b: { wish: WishEta; at: Date },
): number {
  return (
    STATE_ORDER[a.wish.state] - STATE_ORDER[b.wish.state] ||
    (a.wish.eta_days ?? 0) - (b.wish.eta_days ?? 0) ||
    a.at.getTime() - b.at.getTime()
  );
}
