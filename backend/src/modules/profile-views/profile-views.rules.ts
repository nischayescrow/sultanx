/**
 * BF24 · Profile insights, "Who viewed your profile / garage" (SOC-05;
 * Player Profile #15–18, Subscriptions #8, Legal #7, Settings #6).
 *
 * - A view = opening another Captain's full Profile Card (SOC-03) or its
 *   Garage (car) tab, not the Mini-Card; one per viewer per day (#15), kept
 *   per kind so the board's "Profile views" / "Garage views" add up.
 * - The list: viewers from the last 30 days, newest first, with view counts;
 *   VIP members only, owner only (#16), gone when VIP lapses (#18).
 * - Any Captain can opt out of appearing (#17); unset = the market default
 *   (`account_privacy`, market = the Captain's store country), else On.
 */

export const VIEW_KINDS = ['profile', 'garage'] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

/** "viewers from the last 30 days" (#15). */
export const WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * A row lives a day past the window, then Mongo's TTL removes it.
 * TODO(BF24 Q-Ashish-3): rows shown at most (interim 200, totals count all).
 */
export const KEEP_MS = (WINDOW_DAYS + 1) * DAY_MS;
export const MAX_ROWS = 200;

/** One viewer, one day (the stored row). */
export interface ViewDay {
  viewerId: string;
  profile: boolean;
  garage: boolean;
  lastAt: Date;
}

/** One SOC-05a row before the mini-profile is added. */
export interface ViewerAgg {
  viewerId: string;
  profileViews: number;
  garageViews: number;
  /** Board column "n×": profile + garage views (TODO(BF24 Q-Ashish-1)). */
  views: number;
  /** "Viewed your profile" / "garage" / "profile and garage". */
  what: 'profile' | 'garage' | 'both';
  lastAt: Date;
}

export interface ViewTotals {
  viewers: number;
  profile_views: number;
  garage_views: number;
}

/** Start of the shown window: 30 days back, never before this membership began (#18). */
export function windowStart(now: Date, memberSince: Date | null): Date {
  const back = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  return memberSince && memberSince > back ? memberSince : back;
}

/** Per-viewer counts, newest first; days before `since` and hidden viewers left out. */
export function aggregate(
  days: ViewDay[],
  since: Date,
  appears: (viewerId: string) => boolean,
): ViewerAgg[] {
  const by = new Map<string, ViewerAgg>();
  for (const d of days) {
    if (d.lastAt < since || !appears(d.viewerId)) continue;
    let a = by.get(d.viewerId);
    if (!a) {
      a = {
        viewerId: d.viewerId,
        profileViews: 0,
        garageViews: 0,
        views: 0,
        what: 'profile',
        lastAt: d.lastAt,
      };
      by.set(d.viewerId, a);
    }
    if (d.profile) a.profileViews++;
    if (d.garage) a.garageViews++;
    if (d.lastAt > a.lastAt) a.lastAt = d.lastAt;
  }
  const out = [...by.values()].filter(
    (a) => a.profileViews + a.garageViews > 0,
  );
  for (const a of out) {
    a.views = a.profileViews + a.garageViews;
    a.what =
      a.profileViews > 0 && a.garageViews > 0
        ? 'both'
        : a.garageViews > 0
          ? 'garage'
          : 'profile';
  }
  return out.sort(
    (x, y) =>
      y.lastAt.getTime() - x.lastAt.getTime() ||
      x.viewerId.localeCompare(y.viewerId),
  );
}

export function totalsOf(rows: ViewerAgg[]): ViewTotals {
  return {
    viewers: rows.length,
    profile_views: rows.reduce((n, r) => n + r.profileViews, 0),
    garage_views: rows.reduce((n, r) => n + r.garageViews, 0),
  };
}

/** One VIP subscription row, as far as membership goes. */
export interface VipTerm {
  startedAt: Date;
  expiresAt: Date;
  /** The store state gives perks now (active / canceled / grace). */
  entitled: boolean;
  /** Refunded or never paid: never counts as membership. */
  void: boolean;
}

/**
 * When the current membership began, or null when not a member. Back-to-back
 * terms (a plan change replaces the row) are one membership, so the list
 * keeps the views from before the change (#18: only a lapse clears it).
 */
export function membershipSince(terms: VipTerm[], now: Date): Date | null {
  const live = terms.filter((t) => t.entitled && !t.void && t.expiresAt > now);
  if (live.length === 0) return null;
  let since = new Date(Math.min(...live.map((t) => t.startedAt.getTime())));
  const older = terms
    .filter((t) => !t.void)
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  for (const t of older) {
    if (t.startedAt < since && t.expiresAt >= since) since = t.startedAt;
  }
  return since;
}

/** SOC-05a (member) / SOC-05b (never a member) / SOC-05c (lapsed). */
export type InsightsState = 'member' | 'not_member' | 'lapsed';

export function insightsState(
  vipActive: boolean,
  everVip: boolean,
): InsightsState {
  if (vipActive) return 'member';
  return everVip ? 'lapsed' : 'not_member';
}
