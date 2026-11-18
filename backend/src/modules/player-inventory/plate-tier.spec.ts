import {
  PLATE_TIERS_DEFAULTS,
  PlateTiersConfig,
} from '@/modules/config/keys/plate-tiers.schema';
import { plateTag, splitPlate } from './plate-tier';

const tag = (display: string, cfg: PlateTiersConfig = PLATE_TIERS_DEFAULTS) =>
  plateTag(display, cfg);

describe('plateTag (Number Plate Economy #10, #21, #29 + Plate Tiers, GDD 2026-11-18)', () => {
  it('splits a plate into code and number', () => {
    expect(splitPlate('A 1212')).toEqual({ code: 'A', number: '1212' });
    expect(splitPlate('4235')).toEqual({ code: '', number: '4235' });
    expect(splitPlate('KING')).toEqual({ code: '', number: 'KING' });
  });

  it('Default and Edition come before the classes', () => {
    expect(plateTag('4235', PLATE_TIERS_DEFAULTS, { isDefault: true })).toBe(
      'Default',
    );
    expect(tag('A 007 · #23/100')).toBe('Edition');
  });

  describe('Crown (auction only)', () => {
    it.each(['A 7', 'H 44', 'B 07', 'Z 00', 'K 0'])(
      '%s: 1- and 2-digit numbers in every code, leading zeros count',
      (p) => expect(tag(p)).toBe('Crown'),
    );
    it('code A repeated digits only: A 1111 … A 9999 (9 plates)', () => {
      for (let d = 1; d <= 9; d++)
        expect(tag(`A ${String(d).repeat(4)}`)).toBe('Crown');
      expect(tag('A 0000')).not.toBe('Crown');
      expect(tag('A 1234')).not.toBe('Crown');
      expect(tag('A 4582')).not.toBe('Crown');
      expect(tag('B 1111')).not.toBe('Crown');
    });
    it.each(['A 786', 'A 0001', 'A 0007', 'A 1000'])(
      '%s: headline numbers',
      (p) => expect(tag(p)).toBe('Crown'),
    );
    it('headline numbers are code A only', () => {
      expect(tag('B 786')).toBe('Short');
      expect(tag('B 0001')).toBe('Heritage');
      expect(tag('B 1000')).toBe('Classic');
    });
    it('names: KING and SULTAN only', () => {
      expect(tag('KING')).toBe('Crown');
      expect(tag('SULTAN')).toBe('Crown');
      expect(tag('FALCON')).toBeNull();
      expect(tag('King')).toBe('Crown');
    });
    it('live ops can add headline numbers and names (config)', () => {
      const cfg: PlateTiersConfig = {
        ...PLATE_TIERS_DEFAULTS,
        crown: {
          ...PLATE_TIERS_DEFAULTS.crown,
          headline: [...PLATE_TIERS_DEFAULTS.crown.headline, 'A 2030'],
          names: [...PLATE_TIERS_DEFAULTS.crown.names, 'FALCON'],
        },
      };
      expect(tag('A 2030', cfg)).toBe('Crown');
      expect(tag('FALCON', cfg)).toBe('Crown');
      expect(tag('A 2030')).toBe('Classic');
    });
  });

  describe('Prestige', () => {
    it.each(['G 777', 'F 123', 'J 5555', 'C 321', 'B 000', 'B 0000'])(
      '%s: 3-digit repeats and steps, 4-digit repeats outside code A',
      (p) => expect(tag(p)).toBe('Prestige'),
    );
    it('outranks Heritage (a number takes its highest class)', () => {
      expect(tag('B 012')).toBe('Prestige'); // a step, though not 00X
    });
  });

  describe('Heritage (shop, any code)', () => {
    it.each(['Q 1447', 'B 1400', 'B 1499', 'A 1447'])(
      '%s: Hijri years 1400–1499',
      (p) => expect(tag(p)).toBe('Heritage'),
    );
    it('outside the Hijri range is not Heritage', () => {
      expect(tag('B 1399')).toBe('Classic');
      expect(tag('B 1500')).toBe('Classic');
    });
    it.each(['2309', '0212', '2502', '2011', '1812', '1612'])(
      'national day DDMM %s',
      (n) => expect(tag(`C ${n}`)).toBe('Heritage'),
    );
    it('Oman is 2011, not 1811', () => {
      expect(tag('C 1811')).toBe('Classic');
    });
    it.each(['1932', '1961', '1970', '1971'])('founding year %s', (n) =>
      expect(tag(`D ${n}`)).toBe('Heritage'),
    );
    it.each(['966', '971', '965', '968', '974', '973', '0966', '0971', '0974'])(
      'dialling code %s (and its 4-digit form)',
      (n) => expect(tag(`M ${n}`)).toBe('Heritage'),
    );
    it('00X is only 001–009 and 0001–0009', () => {
      for (let d = 1; d <= 9; d++) {
        expect(tag(`R 00${d}`)).toBe('Heritage');
        expect(tag(`R 000${d}`)).toBe('Heritage');
      }
      expect(tag('R 0012')).toBe('Classic');
      expect(tag('R 0010')).toBe('Classic');
      expect(tag('R 0099')).not.toBe('Heritage');
      expect(tag('R 00123')).not.toBe('Heritage');
    });
    it('A 0001 is Crown, B 0001 is Heritage', () => {
      expect(tag('A 0001')).toBe('Crown');
      expect(tag('B 0001')).toBe('Heritage');
    });
  });

  it('Short, Pattern, Classic, Standard (the sheet examples)', () => {
    expect(tag('F 582')).toBe('Short');
    for (const p of ['D 1212', 'K 12345', 'M 4334', 'D 1122', 'K 12321']) {
      expect(tag(p)).toBe('Pattern');
    }
    expect(tag('C 4582')).toBe('Classic');
    expect(tag('B 48271')).toBe('Standard');
    expect(tag('123456')).toBe('Standard'); // the dev pool's 6-digit plates
  });

  it('empty or missing display has no tag', () => {
    expect(plateTag('', PLATE_TIERS_DEFAULTS)).toBeNull();
    expect(plateTag(null, PLATE_TIERS_DEFAULTS)).toBeNull();
  });
});
