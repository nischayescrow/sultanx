import {
  aggregate,
  insightsState,
  KEEP_MS,
  membershipSince,
  totalsOf,
  type ViewDay,
  type VipTerm,
  WINDOW_DAYS,
  windowStart,
} from './profile-views.rules';
import { effectiveViewerListDefault } from '@/modules/config/keys/account-privacy.schema';

const DAY = 86_400_000;
const NOW = new Date('2027-01-20T12:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const row = (
  viewerId: string,
  daysAgo: number,
  profile: boolean,
  garage: boolean,
): ViewDay => ({ viewerId, profile, garage, lastAt: ago(daysAgo) });
const term = (p: Partial<VipTerm>): VipTerm => ({
  startedAt: ago(60),
  expiresAt: ago(-10),
  entitled: true,
  void: false,
  ...p,
});

describe('BF24 profile-views rules (Player Profile #15–18)', () => {
  it('window: 30 days back, never before the membership began (#15, #18)', () => {
    expect(WINDOW_DAYS).toBe(30);
    expect(windowStart(NOW, null)).toEqual(ago(30));
    expect(windowStart(NOW, ago(90))).toEqual(ago(30));
    expect(windowStart(NOW, ago(5))).toEqual(ago(5));
    expect(KEEP_MS).toBe(31 * DAY);
  });

  it('counts per viewer and kind, newest first, "n×" = profile + garage', () => {
    const rows = aggregate(
      [
        row('a', 1, true, false),
        row('a', 3, true, true),
        row('b', 0.5, false, true),
        row('c', 2, true, false),
      ],
      ago(30),
      () => true,
    );
    expect(rows.map((r) => r.viewerId)).toEqual(['b', 'a', 'c']);
    const a = rows[1];
    expect(a).toMatchObject({
      profileViews: 2,
      garageViews: 1,
      views: 3,
      what: 'both',
    });
    expect(a.lastAt).toEqual(ago(1));
    expect(rows[0].what).toBe('garage');
    expect(rows[2].what).toBe('profile');
    expect(totalsOf(rows)).toEqual({
      viewers: 3,
      profile_views: 3,
      garage_views: 2,
    });
  });

  it('days before the window and hidden viewers are left out (#17)', () => {
    const rows = aggregate(
      [
        row('a', 31, true, false),
        row('b', 2, true, false),
        row('c', 1, true, false),
      ],
      ago(30),
      (id) => id !== 'c',
    );
    expect(rows.map((r) => r.viewerId)).toEqual(['b']);
  });

  it('ties keep a stable order', () => {
    const rows = aggregate(
      [row('z', 1, true, false), row('m', 1, true, false)],
      ago(30),
      () => true,
    );
    expect(rows.map((r) => r.viewerId)).toEqual(['m', 'z']);
  });

  it('SOC-05a / b / c states', () => {
    expect(insightsState(true, true)).toBe('member');
    expect(insightsState(false, false)).toBe('not_member');
    expect(insightsState(false, true)).toBe('lapsed');
  });

  describe('membershipSince', () => {
    it('no live entitled row: not a member', () => {
      expect(membershipSince([], NOW)).toBeNull();
      expect(membershipSince([term({ expiresAt: ago(1) })], NOW)).toBeNull();
      expect(membershipSince([term({ entitled: false })], NOW)).toBeNull();
      expect(membershipSince([term({ void: true })], NOW)).toBeNull();
    });

    it('the live row start; a back-to-back earlier term joins it (plan change)', () => {
      const live = term({ startedAt: ago(10) });
      expect(membershipSince([live], NOW)).toEqual(ago(10));
      const before = term({
        startedAt: ago(40),
        expiresAt: ago(10),
        entitled: false,
      });
      expect(membershipSince([live, before], NOW)).toEqual(ago(40));
    });

    it('a gap (lapse) starts a new membership; a refunded term never counts', () => {
      const live = term({ startedAt: ago(10) });
      const old = term({
        startedAt: ago(70),
        expiresAt: ago(20),
        entitled: false,
      });
      expect(membershipSince([live, old], NOW)).toEqual(ago(10));
      const refunded = term({
        startedAt: ago(40),
        expiresAt: ago(5),
        void: true,
      });
      expect(membershipSince([live, refunded], NOW)).toEqual(ago(10));
    });
  });

  // Maulik §95 #29: keyed by the Captain's storeCountry (Profile #17, Ashish
  // §55 #12); an unlisted market, or an unknown / missing storeCountry, uses
  // the global viewer_list_default (unset = On).
  describe('account_privacy market default (Profile #17, Maulik §77, §95 #29)', () => {
    const cfg = {
      viewer_list_default: false,
      viewer_list_default_by_market: { EG: true, MA: false },
    };
    it('a listed market: its own value wins over the global one', () => {
      expect(effectiveViewerListDefault(cfg, 'EG')).toBe(true);
      expect(effectiveViewerListDefault(cfg, 'eg')).toBe(true);
      expect(effectiveViewerListDefault(cfg, 'MA')).toBe(false);
      expect(
        effectiveViewerListDefault({ ...cfg, viewer_list_default: true }, 'MA'),
      ).toBe(false);
    });
    it('an unlisted market uses the global viewer_list_default', () => {
      expect(effectiveViewerListDefault(cfg, 'SA')).toBe(false);
      expect(
        effectiveViewerListDefault({ ...cfg, viewer_list_default: true }, 'SA'),
      ).toBe(true);
      expect(
        effectiveViewerListDefault({ ...cfg, viewer_list_default: null }, 'SA'),
      ).toBe(true);
      expect(
        effectiveViewerListDefault({ viewer_list_default: false }, 'EG'),
      ).toBe(false);
    });
    it('an unknown or missing storeCountry uses the global viewer_list_default', () => {
      for (const country of [null, undefined, '', 'ZZ', 'Egypt']) {
        expect(effectiveViewerListDefault(cfg, country)).toBe(false);
        expect(
          effectiveViewerListDefault(
            { ...cfg, viewer_list_default: null },
            country,
          ),
        ).toBe(true);
      }
      expect(effectiveViewerListDefault({ viewer_list_default: null })).toBe(
        true,
      );
    });
  });
});
