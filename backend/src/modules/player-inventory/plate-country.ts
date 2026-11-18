/**
 * Default plate 4235 country (Number Plate Economy #3; Ashish §22 #3,
 * 2026-11-17): a new Captain starts on the device region's country when it
 * is a GCC country (UAE, KSA, Kuwait, Qatar, Bahrain, Oman), else UAE. The
 * Captain can change it free, any time. Only the default plate's country
 * ever changes; a bought plate keeps the country it was bought for.
 */
export type PlateCountry = 'UAE' | 'KSA' | 'KWT' | 'QAT' | 'BHR' | 'OMN';

export const PLATE_COUNTRY_CODES: readonly PlateCountry[] = [
  'UAE',
  'KSA',
  'KWT',
  'QAT',
  'BHR',
  'OMN',
];

/** Starting country when the device region is not a GCC country (or unknown). */
export const FALLBACK_PLATE_COUNTRY: PlateCountry = 'UAE';

/**
 * Who set the default plate's country. Only `default` / `migration` (or an
 * old row with no country) may still be replaced by the device region; a
 * `region` or `captain` country stays.
 */
export const PLATE_COUNTRY_FROM = {
  DEFAULT: 'default',
  MIGRATION: 'migration',
  REGION: 'region',
  CAPTAIN: 'captain',
} as const;

export type PlateCountryFrom =
  (typeof PLATE_COUNTRY_FROM)[keyof typeof PLATE_COUNTRY_FROM];

/** Region codes (ISO 3166 alpha-2 / alpha-3 and the game's codes) → plate country. */
const BY_REGION: Readonly<Record<string, PlateCountry>> = {
  AE: 'UAE',
  ARE: 'UAE',
  UAE: 'UAE',
  SA: 'KSA',
  SAU: 'KSA',
  KSA: 'KSA',
  KW: 'KWT',
  KWT: 'KWT',
  QA: 'QAT',
  QAT: 'QAT',
  BH: 'BHR',
  BHR: 'BHR',
  OM: 'OMN',
  OMN: 'OMN',
};

/**
 * The plate country for a device region: a bare region code ("SA", "SAU",
 * "KSA") or a locale tag ("ar-SA", "en_AE", "ar-Arab-AE": only the subtags
 * after the language count). Anything else, or nothing, → UAE.
 */
export function plateCountryFromRegion(region?: string | null): PlateCountry {
  const text = (region ?? '').trim().toUpperCase();
  if (!text) return FALLBACK_PLATE_COUNTRY;
  const parts = text.split(/[-_]/).filter(Boolean);
  const candidates = parts.length > 1 ? parts.slice(1) : parts;
  for (const part of candidates) {
    const country = BY_REGION[part];
    if (country) return country;
  }
  return FALLBACK_PLATE_COUNTRY;
}

/** True while the device region may still set the default plate's country. */
export function regionMaySet(plate: {
  country?: string | null;
  countryFrom?: string | null;
}): boolean {
  if (!plate.country) return true;
  return (
    plate.countryFrom === PLATE_COUNTRY_FROM.DEFAULT ||
    plate.countryFrom === PLATE_COUNTRY_FROM.MIGRATION
  );
}
