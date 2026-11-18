import {
  FALLBACK_PLATE_COUNTRY,
  plateCountryFromRegion,
  regionMaySet,
} from './plate-country';

describe('default plate country from the device region (Number Plate #3; Ashish §22 #3)', () => {
  it.each([
    ['AE', 'UAE'],
    ['ARE', 'UAE'],
    ['SA', 'KSA'],
    ['sau', 'KSA'],
    ['KSA', 'KSA'],
    ['KW', 'KWT'],
    ['QA', 'QAT'],
    ['BH', 'BHR'],
    ['OM', 'OMN'],
    ['ar-SA', 'KSA'],
    ['en_AE', 'UAE'],
    ['ar-Arab-KW', 'KWT'],
    [' qa ', 'QAT'],
  ])('GCC region %s → %s', (region, country) => {
    expect(plateCountryFromRegion(region)).toBe(country);
  });

  it.each(['US', 'IN', 'GB', 'EG', 'JO', 'om-ET', 'xx', ''])(
    'non-GCC or unknown region %p → UAE',
    (region) => {
      expect(plateCountryFromRegion(region)).toBe('UAE');
    },
  );

  it('no region at all → UAE', () => {
    expect(plateCountryFromRegion(undefined)).toBe(FALLBACK_PLATE_COUNTRY);
    expect(plateCountryFromRegion(null)).toBe('UAE');
  });

  it('the region sets the country only while it is unset or a default', () => {
    expect(regionMaySet({})).toBe(true);
    expect(regionMaySet({ country: null })).toBe(true);
    expect(regionMaySet({ country: 'UAE', countryFrom: 'default' })).toBe(true);
    expect(regionMaySet({ country: 'UAE', countryFrom: 'migration' })).toBe(
      true,
    );
    expect(regionMaySet({ country: 'KSA', countryFrom: 'region' })).toBe(false);
    expect(regionMaySet({ country: 'QAT', countryFrom: 'captain' })).toBe(
      false,
    );
    // A country set before this rule existed was the Captain's pick.
    expect(regionMaySet({ country: 'OMN' })).toBe(false);
  });
});
