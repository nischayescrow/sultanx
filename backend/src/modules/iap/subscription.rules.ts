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
 * banked days stay claimable after it ends (nothing new after a lapse). A
 * refunded term unlocks nothing more.
 */
export function claimsUnlocked(term: ClaimTerm, now: Date): number {
  if (term.claims <= 0) return 0;
  if (term.revokedAt) return Math.min(term.claimed, term.claims);
  if (now >= term.endAt) return term.claims;
  if (now < term.startAt) return 0;
  return Math.min(term.claims, riyadhDaysBetween(term.startAt, now) + 1);
}

/** Claims ready now (banked days included). */
export function claimableNow(term: ClaimTerm, now: Date): number {
  return Math.max(0, claimsUnlocked(term, now) - term.claimed);
}

/** When the next claim unlocks (null when none is left to unlock). */
export function nextClaimAt(term: ClaimTerm, now: Date): Date | null {
  if (term.revokedAt || term.claims <= 0) return null;
  if (claimsUnlocked(term, now) >= term.claims) return null;
  const next = riyadhStartOfNextDay(now);
  return next < term.endAt ? next : term.endAt;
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
