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

  it('defaults are valid and map the three values to themselves', () => {
    expect(
      analyticsAttributionSchema.safeParse(ANALYTICS_ATTRIBUTION_DEFAULTS)
        .success,
    ).toBe(true);
    for (const v of ['creator_x', 'meta', 'organic'] as const) {
      expect(mapUtmSource(v, ANALYTICS_ATTRIBUTION_DEFAULTS)).toBe(v);
    }
  });

  it('exact first, then prefixes; case and spaces ignored', () => {
    expect(mapUtmSource('Facebook_Ads ', cfg)).toBe('meta');
    expect(mapUtmSource('cx_drifter99', cfg)).toBe('creator_x');
  });

  it('unknown → organic (Play default google-play too)', () => {
    for (const raw of ['google-play', '(not set)']) {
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
        exact: { tiktok: 'tiktok' },
        prefixes: [],
      }).success,
    ).toBe(false);
  });
});
