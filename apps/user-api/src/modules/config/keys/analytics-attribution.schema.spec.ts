import {
  ANALYTICS_ATTRIBUTION_DEFAULTS,
  analyticsAttributionSchema,
  mapUtmSource,
} from './analytics-attribution.schema';

describe('ua_source mapping (Maulik §53, Nischay Q3)', () => {
  const cfg = {
    exact: {
      ...ANALYTICS_ATTRIBUTION_DEFAULTS.exact,
      facebook_ads: 'meta' as const,
    },
    prefixes: [{ prefix: 'cx_', source: 'creator_x' as const }],
  };

  it('defaults are valid; every GDD value maps to itself (GDD 2026-11-26)', () => {
    expect(
      analyticsAttributionSchema.safeParse(ANALYTICS_ATTRIBUTION_DEFAULTS)
        .success,
    ).toBe(true);
    for (const v of [
      'creator_x',
      'creator_ahmed_drifts',
      'meta',
      'tiktok',
      'snap',
      'google',
      'organic',
    ]) {
      expect(mapUtmSource(v, ANALYTICS_ATTRIBUTION_DEFAULTS)).toBe(v);
    }
    expect(mapUtmSource('TikTok', ANALYTICS_ATTRIBUTION_DEFAULTS)).toBe(
      'tiktok',
    );
  });

  it('Maulik §71.2-3: creator_<code> = a-z 0-9 _ ≤ 28 chars, kept when unlisted; else organic + logged', () => {
    const ok = 'creator_' + 'a'.repeat(28);
    const seen: string[] = [];
    const log = (v: string) => seen.push(v);
    for (const good of [ok, 'creator_ahmed_99', 'creator_new_one']) {
      expect(mapUtmSource(good, ANALYTICS_ATTRIBUTION_DEFAULTS, log)).toBe(
        good,
      );
    }
    expect(seen).toEqual([]);
    const bad = [
      'creator_',
      'creator_' + 'a'.repeat(29),
      'creator',
      'creator_ahmed-drifts',
      'creator_ahmed.x',
    ];
    for (const b of bad) {
      expect(mapUtmSource(b, ANALYTICS_ATTRIBUTION_DEFAULTS, log)).toBe(
        'organic',
      );
    }
    expect(seen).toEqual(bad);
    expect(mapUtmSource('organic', ANALYTICS_ATTRIBUTION_DEFAULTS, log)).toBe(
      'organic',
    );
    expect(seen).toHaveLength(bad.length); // a real organic is not logged
  });

  it('the old dev entry (creator_x / meta / organic) still parses', () => {
    expect(
      analyticsAttributionSchema.safeParse({
        exact: { creator_x: 'creator_x', meta: 'meta', organic: 'organic' },
        prefixes: [],
      }).success,
    ).toBe(true);
  });

  it('exact first, then prefixes; case and spaces ignored', () => {
    expect(mapUtmSource('Facebook_Ads ', cfg)).toBe('meta');
    expect(mapUtmSource('cx_drifter99', cfg)).toBe('creator_x');
  });

  it('unknown → organic (Play default google-play too)', () => {
    for (const raw of ['google-play', '(not set)', 'referral']) {
      expect(mapUtmSource(raw, cfg)).toBe('organic');
    }
  });

  it('empty, blank or missing → null: not reported, ua_source stays open', () => {
    for (const raw of ['', '   ', undefined, null]) {
      expect(mapUtmSource(raw, cfg)).toBeNull();
    }
  });

  it('rejects values that are not a lower-case utm token or another source', () => {
    expect(
      analyticsAttributionSchema.safeParse({
        exact: { 'Bad Value': 'meta' },
        prefixes: [],
      }).success,
    ).toBe(false);
    expect(
      analyticsAttributionSchema.safeParse({
        exact: { fb: 'facebook' },
        prefixes: [],
      }).success,
    ).toBe(false);
    expect(
      analyticsAttributionSchema.safeParse({
        exact: {},
        prefixes: [{ prefix: 'cx_', source: 'creator_' }],
      }).success,
    ).toBe(false);
    expect(
      analyticsAttributionSchema.safeParse({
        exact: { yt_ahmed: 'creator_ahmed', tt: 'tiktok' },
        prefixes: [{ prefix: 'snp', source: 'snap' }],
      }).success,
    ).toBe(true);
  });
});
