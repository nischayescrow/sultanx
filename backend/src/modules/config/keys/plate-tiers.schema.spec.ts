import { PLATE_TIERS_DEFAULTS, plateTiersSchema } from './plate-tiers.schema';
import { CONFIG_REGISTRY } from './registry';

const withCrown = (crown: Partial<typeof PLATE_TIERS_DEFAULTS.crown>) => ({
  ...PLATE_TIERS_DEFAULTS,
  crown: { ...PLATE_TIERS_DEFAULTS.crown, ...crown },
});
const withHeritage = (
  heritage: Partial<typeof PLATE_TIERS_DEFAULTS.heritage>,
) => ({
  ...PLATE_TIERS_DEFAULTS,
  heritage: { ...PLATE_TIERS_DEFAULTS.heritage, ...heritage },
});

describe('plate_tiers config key (Plate Tiers sheet, GDD 2026-11-18)', () => {
  it('is registered with the GDD lists as defaults, editable by design and live ops', () => {
    const def = CONFIG_REGISTRY.plate_tiers;
    expect(def.defaults).toBe(PLATE_TIERS_DEFAULTS);
    expect(plateTiersSchema.safeParse(PLATE_TIERS_DEFAULTS).success).toBe(true);
    expect(PLATE_TIERS_DEFAULTS.crown.headline).toEqual([
      'A 786',
      'A 0001',
      'A 0007',
      'A 1000',
    ]);
    expect(PLATE_TIERS_DEFAULTS.crown.names).toEqual(['KING', 'SULTAN']);
    expect(PLATE_TIERS_DEFAULTS.heritage.national_days).not.toContain('1811');
  });

  it('accepts a live-ops headline number and name', () => {
    expect(
      plateTiersSchema.safeParse(
        withCrown({
          headline: [...PLATE_TIERS_DEFAULTS.crown.headline, 'B 1'],
          names: [...PLATE_TIERS_DEFAULTS.crown.names, 'FALCON'],
        }),
      ).success,
    ).toBe(true);
  });

  it.each([
    ['a headline listed twice', withCrown({ headline: ['A 786', 'A 786'] })],
    ['a headline without a code', withCrown({ headline: ['786'] })],
    ['a lower-case name', withCrown({ names: ['king'] })],
    ['a name with digits', withCrown({ names: ['K1NG'] })],
    ['3-digit Crown numbers', withCrown({ max_digits: 3 })],
    ['a 3-digit national day', withHeritage({ national_days: ['230'] })],
    ['a 4-digit dialling code', withHeritage({ dialling_codes: ['0966'] })],
    [
      'Hijri years from after to',
      withHeritage({ hijri_years: { from: 1499, to: 1400 } }),
    ],
    ['00X above 9', withHeritage({ zero_prefixed_max: 10 })],
    ['an unknown field', { ...PLATE_TIERS_DEFAULTS, prestige: {} }],
  ])('refuses %s', (_label, payload) => {
    expect(plateTiersSchema.safeParse(payload).success).toBe(false);
  });
});
