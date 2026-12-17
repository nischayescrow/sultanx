import {
  monthsBetween,
  riyadhMonthKey,
  riyadhSeasonAt,
  riyadhStartOfDay,
  riyadhStartOfNextDay,
} from '../clock/clock.util';
import type { SeasonDef } from '../config/keys/season-calendar.schema';
import type { SubscriptionsConfig } from '../config/keys/subscriptions.schema';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The term fields the claim rules read. */
export interface ClaimTerm {
  startAt: Date;
  endAt: Date;
  claims: number;
  claimed: number;
  revokedAt?: Date | null;
  /** BF15 · #19: the store has not taken this order's payment yet (grace) or it failed. */
  awaitingPayment?: boolean | null;
  /** BF15 · #19: the payment failed (account hold / expiry): nothing banks any more. */
  paymentFailedAt?: Date | null;
}

/** BF15 · #19: the order behind the term is paid (rows before BF15 have no flag = paid). */
export function termPaid(term: Pick<ClaimTerm, 'awaitingPayment'>): boolean {
  return !term.awaitingPayment;
}

/**
 * BF70 · TC-110: a store order id in its subscription. The purchase is
 * `GPA.x` (n = -1), its renewals are `GPA.x..0`, `GPA.x..1` …
 */
export function orderIndex(orderId: string): { base: string; n: number } {
  const m = /^(.+)\.\.(\d+)$/.exec(orderId);
  return m ? { base: m[1], n: Number(m[2]) } : { base: orderId, n: -1 };
}

/** BF70 · TC-110: every order before `latest`, oldest first (`latest` too with `inclusive`). */
export function ordersUpTo(latest: string, inclusive: boolean): string[] {
  const { base, n } = orderIndex(latest);
  const out: string[] = [];
  for (let i = -1; i < n; i++) out.push(i < 0 ? base : `${base}..${i}`);
  if (inclusive) out.push(latest);
  return out;
}

/** Whole Asia/Riyadh days from `from`'s day to `to`'s day (0 = same day). */
export function riyadhDaysBetween(from: Date, to: Date): number {
  return Math.round(
    (riyadhStartOfDay(to).getTime() - riyadhStartOfDay(from).getTime()) /
      DAY_MS,
  );
}

/**
 * Daily claims unlocked so far (Subscriptions #1–4, #12; user 2026-11-25):
 * one per Asia/Riyadh day from the purchase day, and the rest of the term's
 * claims at its end, so a term always pays its 6 / 30 claims whatever its
 * length (Royal = 30 claims every term). Missed days bank; a paid term's
 * banked days stay claimable after it ends (#18: one lump on next open,
 * nothing new after a lapse). A refunded term unlocks nothing more. A term
 * whose payment the store has not taken (#19, grace) unlocks nothing until
 * it is paid: its days bank (`claimsBanked`) and pay out at once then.
 */
export function claimsUnlocked(term: ClaimTerm, now: Date): number {
  if (!termPaid(term)) return Math.min(term.claimed, term.claims);
  return claimsByDate(term, now);
}

/**
 * Claims the term's days have reached by `now`. A paid term pays the rest of
 * its claims at its end; unpaid days (grace) count only up to the end.
 */
function claimsByDate(term: ClaimTerm, now: Date, restAtEnd = true): number {
  if (term.claims <= 0) return 0;
  if (term.revokedAt) return Math.min(term.claimed, term.claims);
  let at = now;
  if (now >= term.endAt) {
    if (restAtEnd) return term.claims;
    at = new Date(new Date(term.endAt).getTime() - 1);
  }
  if (at < term.startAt) return 0;
  return Math.min(term.claims, riyadhDaysBetween(term.startAt, at) + 1);
}

/** Claims ready now (banked days included). */
export function claimableNow(term: ClaimTerm, now: Date): number {
  return Math.max(0, claimsUnlocked(term, now) - term.claimed);
}

/**
 * BF15 · #19: days banked in grace, waiting for the renewal payment (0 on a
 * paid term). They become claimable together the moment the store says paid,
 * and never if the payment fails.
 */
export function claimsBanked(term: ClaimTerm, now: Date): number {
  if (termPaid(term) || term.paymentFailedAt) return 0;
  return Math.max(0, claimsByDate(term, now, false) - term.claimed);
}

/**
 * BF15b · NT-004 Copy B `{bank_days}`: whole days left in the term (a part
 * day counts as one; 0 once it has ended). Unclaimed days bank until then.
 */
export function termDaysLeft(
  term: Pick<ClaimTerm, 'endAt'>,
  now: Date,
): number {
  const ms = new Date(term.endAt).getTime() - now.getTime();
  return ms > 0 ? Math.ceil(ms / DAY_MS) : 0;
}

/** When the next claim unlocks (null when none is left to unlock, or the payment is pending). */
export function nextClaimAt(term: ClaimTerm, now: Date): Date | null {
  if (term.revokedAt || term.claims <= 0 || !termPaid(term)) return null;
  if (claimsUnlocked(term, now) >= term.claims) return null;
  const next = riyadhStartOfNextDay(now);
  return next < term.endAt ? next : term.endAt;
}

/**
 * BF15 · Subscriptions #17: the season's member car is owed to a VIP whose
 * paid membership covers a moment in month 1 of that season: the daily job
 * on the season's first day (every active VIP), or the purchase / payment
 * later in month 1. Once per season (the caller checks earlier grants).
 * Null outside month 1, or when the season has no car configured.
 */
export function memberCarDue(
  at: { season: number; month: number } | null,
  cfg: Pick<SubscriptionsConfig, 'member_rewards'>,
): { kind: 'car'; code: string; season: number } | null {
  if (!at || at.month !== 1) return null;
  const r = cfg.member_rewards.find((x) => x.season === at.season);
  return r?.car_code
    ? { kind: 'car', code: r.car_code, season: at.season }
    : null;
}

/**
 * Season and season month (1 / 2) of an instant (Rank Algorithm #3: a
 * season is 2 calendar months, Season 1 one month); null before Season 1.
 */
export function seasonMonthOf(
  at: Date,
  seasons: readonly SeasonDef[],
): { season: number; month: number } | null {
  const s = riyadhSeasonAt(at, seasons);
  if (!s) return null;
  return {
    season: s.id,
    month: monthsBetween(s.start, riyadhMonthKey(at)) + 1,
  };
}

/**
 * The season whose member rewards the VIP page (STO-22) shows: the current
 * one, or Season 1 before it starts. A Captain who joins before Season 1 gets
 * its car on the season's first day (Subscriptions #17), so that is the car
 * to show. Display only: grants keep using seasonMonthOf.
 */
export function seasonShownOf(
  at: Date,
  seasons: readonly SeasonDef[],
): { season: number; month: number } | null {
  if (seasons.length === 0) return null;
  return seasonMonthOf(at, seasons) ?? { season: seasons[0].id, month: 1 };
}

export type OfferCardKind = 'vaults' | 'vip';

export interface OfferCardInput {
  completedMatches: number;
  /** The Captain's last completed match (G01 settle). */
  last: { matchId: string; outcome: string | null } | null;
  card: {
    shownAt: Date | null;
    shownForMatchId: string | null;
    lastKind: OfferCardKind | null;
    dismissedUntil: Date | null;
  } | null;
  /** Holds any vault / VIP now. */
  held: { vaults: boolean; vip: boolean };
  now: Date;
  rules: SubscriptionsConfig['offer_card'];
}

export type OfferCardDecision =
  | { show: false; reason: string }
  | { show: true; kind: OfferCardKind; markShown: boolean };

/**
 * LOB-06 lobby offer card (Subscriptions #11; Onboarding #5): no popup; from
 * Match 20, one card after a win, at most once per 7 days, never after a
 * loss; dismiss = 14 days quiet. It alternates Vaults (LOB-06a) and VIP
 * (LOB-06b); members of one see only the other; members of both see none.
 * The lobby right after the win keeps showing the same card.
 */
export function offerCardDecision(i: OfferCardInput): OfferCardDecision {
  const allowed: OfferCardKind[] = [];
  if (!i.held.vaults) allowed.push('vaults');
  if (!i.held.vip) allowed.push('vip');
  if (!allowed.length) return { show: false, reason: 'member_of_both' };
  if (i.completedMatches < i.rules.min_matches) {
    return { show: false, reason: 'before_min_matches' };
  }
  if (!i.last || i.last.outcome !== 'win') {
    return { show: false, reason: 'not_after_win' };
  }
  const c = i.card;
  if (c?.dismissedUntil && c.dismissedUntil > i.now) {
    return { show: false, reason: 'dismissed' };
  }
  if (c?.shownForMatchId && c.shownForMatchId === i.last.matchId) {
    // Same post-win lobby: the card shown for this win stays.
    return c.lastKind && allowed.includes(c.lastKind)
      ? { show: true, kind: c.lastKind, markShown: false }
      : { show: false, reason: 'now_member' };
  }
  if (
    c?.shownAt &&
    i.now.getTime() - c.shownAt.getTime() < i.rules.every_days * DAY_MS
  ) {
    return { show: false, reason: 'weekly_cap' };
  }
  const kind =
    allowed.length === 1
      ? allowed[0]
      : c?.lastKind === 'vaults'
        ? 'vip'
        : 'vaults';
  return { show: true, kind, markShown: true };
}
