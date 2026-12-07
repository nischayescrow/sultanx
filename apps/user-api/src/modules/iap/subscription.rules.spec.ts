import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import { SUBSCRIPTIONS_DEFAULTS } from '../config/keys/subscriptions.schema';
import {
  claimableNow,
  claimsBanked,
  claimsUnlocked,
  memberCarDue,
  nextClaimAt,
  termPaid,
  offerCardDecision,
  seasonMonthOf,
  seasonShownOf,
  type OfferCardInput,
} from './subscription.rules';

/** Asia/Riyadh is UTC+3 all year: 2026-12-01T00:00+03:00 = 2026-11-30T21:00Z. */
const riyadh = (day: string, hh = 12) =>
  new Date(`${day}T${String(hh).padStart(2, '0')}:00:00+03:00`);

describe('M19 vault claims (Subscriptions #1–4, #12)', () => {
  const falcon = (claimed = 0) => ({
    startAt: riyadh('2026-12-01', 10),
    endAt: riyadh('2026-12-08', 10),
    claims: 6,
    claimed,
  });

  it('one claim per Riyadh day from the purchase day; missed days bank', () => {
    expect(claimsUnlocked(falcon(), riyadh('2026-12-01', 23))).toBe(1);
    expect(claimsUnlocked(falcon(), riyadh('2026-12-02', 0))).toBe(2);
    // 3 days missed → 4 ready at once (one claim)
    expect(claimableNow(falcon(), riyadh('2026-12-04'))).toBe(4);
    expect(claimableNow(falcon(2), riyadh('2026-12-04'))).toBe(2);
  });

  it('never more than the term grants (Falcon 6)', () => {
    expect(claimsUnlocked(falcon(), riyadh('2026-12-07'))).toBe(6);
    expect(claimableNow(falcon(6), riyadh('2026-12-07'))).toBe(0);
  });

  it('Royal = 30 claims every term, whatever the month length (28-day February)', () => {
    const feb = {
      startAt: riyadh('2027-02-01', 9),
      endAt: riyadh('2027-03-01', 9),
      claims: 30,
      claimed: 27,
    };
    expect(claimsUnlocked(feb, riyadh('2027-02-28'))).toBe(28);
    // the term ended: the 2 claims left arrive with the rest (2,250 RG always)
    expect(claimsUnlocked(feb, riyadh('2027-03-01', 10))).toBe(30);
    expect(claimableNow(feb, riyadh('2027-03-01', 10))).toBe(3);
  });

  it('banked days of a paid term stay claimable after it lapsed (user 2026-11-25)', () => {
    expect(claimableNow(falcon(2), riyadh('2027-01-20'))).toBe(4);
  });

  it('a refunded term unlocks nothing more', () => {
    const t = { ...falcon(2), revokedAt: riyadh('2026-12-05') };
    expect(claimableNow(t, riyadh('2026-12-07'))).toBe(0);
  });

  it('next claim = next Riyadh midnight inside the term; none when all are unlocked', () => {
    expect(nextClaimAt(falcon(), riyadh('2026-12-03', 15))?.toISOString()).toBe(
      riyadh('2026-12-04', 0).toISOString(),
    );
    expect(nextClaimAt(falcon(), riyadh('2026-12-07', 15))).toBeNull();
  });
});

describe('M19 season month (member car month 1, accessory month 2)', () => {
  const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
  it('Season 1 = Jan 2027 (one month); the Ramadan season Feb–Mar 2027 (BF19)', () => {
    expect(seasonMonthOf(riyadh('2027-01-15'), seasons)).toEqual({
      season: 1,
      month: 1,
    });
    expect(seasonMonthOf(riyadh('2027-02-01', 1), seasons)).toEqual({
      season: 2,
      month: 1,
    });
    expect(seasonMonthOf(riyadh('2027-03-14'), seasons)).toEqual({
      season: 2,
      month: 2,
    });
    expect(seasonMonthOf(riyadh('2026-12-20'), seasons)).toBeNull();
  });

  it('the VIP page shows Season 1 before it starts, then the current season', () => {
    expect(seasonShownOf(riyadh('2026-11-27'), seasons)).toEqual({
      season: 1,
      month: 1,
    });
    expect(seasonShownOf(riyadh('2027-03-14'), seasons)).toEqual({
      season: 2,
      month: 2,
    });
    expect(seasonShownOf(riyadh('2026-11-27'), [])).toBeNull();
  });
});

describe('M19 LOB-06 lobby offer card (Subscriptions #11; Onboarding #5)', () => {
  const now = riyadh('2027-01-10');
  const base = (over: Partial<OfferCardInput> = {}): OfferCardInput => ({
    completedMatches: 20,
    last: { matchId: 'm1', outcome: 'win' },
    card: null,
    held: { vaults: false, vip: false },
    now,
    rules: { min_matches: 20, every_days: 7, dismiss_days: 14 },
    ...over,
  });

  it('from Match 20, after a win: Vaults first', () => {
    expect(offerCardDecision(base({ completedMatches: 19 })).show).toBe(false);
    expect(offerCardDecision(base())).toEqual({
      show: true,
      kind: 'vaults',
      markShown: true,
    });
  });

  it('never after a loss, a draw or a mode without a result', () => {
    for (const outcome of ['loss', 'draw', null]) {
      expect(
        offerCardDecision(base({ last: { matchId: 'm1', outcome } })).show,
      ).toBe(false);
    }
    expect(offerCardDecision(base({ last: null })).show).toBe(false);
  });

  it('at most once per 7 days; the same post-win lobby keeps the card', () => {
    const shown = {
      shownAt: riyadh('2027-01-08'),
      shownForMatchId: 'm0',
      lastKind: 'vaults' as const,
      dismissedUntil: null,
    };
    expect(offerCardDecision(base({ card: shown })).show).toBe(false);
    expect(
      offerCardDecision(base({ card: { ...shown, shownForMatchId: 'm1' } })),
    ).toEqual({
      show: true,
      kind: 'vaults',
      markShown: false,
    });
  });

  it('alternates Vaults / VIP', () => {
    const card = {
      shownAt: riyadh('2027-01-01'),
      shownForMatchId: 'm0',
      lastKind: 'vaults' as const,
      dismissedUntil: null,
    };
    expect(offerCardDecision(base({ card }))).toEqual({
      show: true,
      kind: 'vip',
      markShown: true,
    });
    expect(
      offerCardDecision(base({ card: { ...card, lastKind: 'vip' } })),
    ).toMatchObject({ kind: 'vaults' });
  });

  it('members of one see only the other; members of both see none', () => {
    expect(
      offerCardDecision(base({ held: { vaults: true, vip: false } })),
    ).toMatchObject({ kind: 'vip' });
    expect(
      offerCardDecision(base({ held: { vaults: false, vip: true } })),
    ).toMatchObject({ kind: 'vaults' });
    expect(
      offerCardDecision(base({ held: { vaults: true, vip: true } })).show,
    ).toBe(false);
  });

  it('dismiss = 14 days quiet', () => {
    const card = {
      shownAt: riyadh('2026-12-01'),
      shownForMatchId: 'm0',
      lastKind: 'vip' as const,
      dismissedUntil: riyadh('2027-01-15'),
    };
    expect(offerCardDecision(base({ card })).show).toBe(false);
    expect(
      offerCardDecision(base({ card, now: riyadh('2027-01-16') })).show,
    ).toBe(true);
  });
});

describe('BF15 · Subscriptions #19 grace: unpaid terms bank, pay nothing', () => {
  const renewal = (over: Record<string, unknown> = {}) => ({
    startAt: riyadh('2027-01-01', 10),
    endAt: riyadh('2027-01-08', 10), // Royal grace: 7 days
    claims: 30,
    claimed: 0,
    awaitingPayment: true,
    ...over,
  });

  it('a term in grace unlocks nothing; its days bank up to the grace end (no rest-at-end)', () => {
    expect(termPaid(renewal())).toBe(false);
    expect(termPaid({})).toBe(true); // rows before BF15 = paid
    expect(claimableNow(renewal(), riyadh('2027-01-04'))).toBe(0);
    expect(claimsBanked(renewal(), riyadh('2027-01-04'))).toBe(4);
    expect(nextClaimAt(renewal(), riyadh('2027-01-04'))).toBeNull();
    // past the grace end: the Riyadh days 1–8 Jan it touched, not 30
    expect(claimsBanked(renewal(), riyadh('2027-01-09'))).toBe(8);
  });

  it('paid: the banked days are claimable at once; failed: nothing banks or pays', () => {
    const paid = renewal({
      awaitingPayment: false,
      endAt: riyadh('2027-02-01', 10),
    });
    expect(claimableNow(paid, riyadh('2027-01-04'))).toBe(4);
    expect(claimsBanked(paid, riyadh('2027-01-04'))).toBe(0);
    const failed = renewal({ paymentFailedAt: riyadh('2027-01-08', 11) });
    expect(claimableNow(failed, riyadh('2027-01-20'))).toBe(0);
    expect(claimsBanked(failed, riyadh('2027-01-20'))).toBe(0);
  });
});

describe('BF15 · Subscriptions #17 member car timing', () => {
  it('owed in month 1 of a season with a car; never in month 2 or before Season 1', () => {
    expect(
      memberCarDue({ season: 1, month: 1 }, SUBSCRIPTIONS_DEFAULTS),
    ).toEqual({
      kind: 'car',
      code: 'CAR-M01',
      season: 1,
    });
    expect(
      memberCarDue({ season: 2, month: 2 }, SUBSCRIPTIONS_DEFAULTS),
    ).toBeNull();
    expect(
      memberCarDue({ season: 2, month: 1 }, SUBSCRIPTIONS_DEFAULTS),
    ).toEqual({ kind: 'car', code: 'CAR-M02', season: 2 }); // Ramadan season (#21)
    expect(
      memberCarDue({ season: 3, month: 1 }, SUBSCRIPTIONS_DEFAULTS),
    ).toBeNull(); // no car set
    expect(memberCarDue(null, SUBSCRIPTIONS_DEFAULTS)).toBeNull();
    // the season's first day (Riyadh) is month 1
    expect(
      seasonMonthOf(riyadh('2027-01-01', 0), SEASON_CALENDAR_DEFAULTS.seasons),
    ).toEqual({
      season: 1,
      month: 1,
    });
  });
});
