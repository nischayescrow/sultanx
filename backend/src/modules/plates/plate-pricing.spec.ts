import { PLATES_DEFAULTS } from '../config/keys/plates.schema';
import { PLATE_TIERS_DEFAULTS } from '../config/keys/plate-tiers.schema';
import { fromKey, parsePlate } from './plate-id';
import {
  classOf,
  defaultSegment,
  ladderAt,
  nextDropWindow,
  overlapsCarDrop,
  rarityOf,
  rarityOfDisplay,
  shopPrice,
} from './plate-pricing';

const plate = (code: string, number: string) =>
  parsePlate({ country: 'UAE', code, number });

const price = (code: string, number: string, cfg = PLATES_DEFAULTS) => {
  const p = plate(code, number);
  return shopPrice(p, classOf(p, PLATE_TIERS_DEFAULTS), cfg);
};

describe('plate ID (Number Plate Economy #1, #5)', () => {
  it('normalises input into one registry key per plate', () => {
    expect(
      parsePlate({ country: 'uae', code: 'd', number: ' 1212 ' }),
    ).toMatchObject({
      key: 'UAE:D:1212',
      display: 'D 1212',
    });
    expect(plate('D', '1212').key).not.toBe(
      parsePlate({ country: 'KSA', code: 'D', number: '1212' }).key,
    );
  });

  it('leading zeros count: 07 and 7 are two plates', () => {
    expect(plate('D', '07').key).toBe('UAE:D:07');
    expect(plate('D', '07').key).not.toBe(plate('D', '7').key);
  });

  it('numbers only, 1–5 digits, one code letter; Crown names have no code', () => {
    const bad = { response: expect.objectContaining({ code: 'BAD_PLATE' }) };
    expect(() => plate('D', '123456')).toThrow();
    expect(() => plate('D', 'HELLO1')).toThrow();
    expect(() => plate('', '1212')).toThrow();
    expect(() => plate('DD', '1212')).toThrow();
    expect(() =>
      parsePlate({ country: 'XX', code: 'D', number: '1' }),
    ).toThrow();
    try {
      plate('D', '123456');
    } catch (e) {
      expect(e).toMatchObject(bad);
    }
    expect(plate('', 'KING')).toMatchObject({
      key: 'UAE::KING',
      display: 'KING',
    });
  });

  it('fromKey round-trips only well-formed keys', () => {
    expect(fromKey('UAE:A:7')).toMatchObject({
      code: 'A',
      number: '7',
      display: 'A 7',
    });
    expect(fromKey('UAE:a:7')).toBeNull();
    expect(fromKey('nope')).toBeNull();
  });
});

describe('Direct-buy price by class (#8, #22)', () => {
  it('class prices from the Plate Tiers sheet; RG = RC ÷ 10', () => {
    expect(price('D', '58213')).toEqual({ rc: 50, rg: 5 }); // Standard
    expect(price('D', '5821')).toEqual({ rc: 150, rg: 15 }); // Classic
    expect(price('D', '1212')).toEqual({ rc: 400, rg: 40 }); // Pattern
    expect(price('D', '582')).toEqual({ rc: 800, rg: 80 }); // Short
    expect(price('D', '1445')).toEqual({ rc: 1200, rg: 120 }); // Heritage (Hijri year)
    expect(price('D', '777')).toEqual({ rc: 2500, rg: 250 }); // Prestige
  });

  it('code A doubles the class price, capped at 5,000 RC', () => {
    expect(price('A', '5821')).toEqual({ rc: 300, rg: 30 });
    expect(price('A', '777')).toEqual({ rc: 5000, rg: 500 });
    expect(
      price('A', '1445', {
        ...PLATES_DEFAULTS,
        code_a: { multiplier: 5, cap: 5000 },
      }),
    ).toEqual({
      rc: 5000,
      rg: 500,
    });
  });

  it('RG rounds up at the admin rate (never an exchange)', () => {
    expect(price('D', '5821', { ...PLATES_DEFAULTS, rg_rate: 7 })).toEqual({
      rc: 150,
      rg: 22,
    });
  });

  it('Crown plates are never sold in the shop', () => {
    expect(price('D', '77')).toBeNull();
    expect(price('A', '7777')).toBeNull();
    expect(price('', 'SULTAN')).toBeNull();
  });

  it('segment and rarity seal (code A one step up, Crown = Royal)', () => {
    const tag = (c: string, n: string) =>
      classOf(plate(c, n), PLATE_TIERS_DEFAULTS);
    expect(defaultSegment(tag('D', '77'))).toBe('crown');
    expect(defaultSegment(tag('D', '5821'))).toBe('direct');
    expect(rarityOf(plate('D', '1212'), tag('D', '1212'))).toBe('rare');
    expect(rarityOf(plate('A', '1212'), tag('A', '1212'))).toBe('epic');
    expect(rarityOf(plate('A', '777'), tag('A', '777'))).toBe('legendary');
    expect(rarityOf(plate('D', '77'), tag('D', '77'))).toBe('royal');
  });

  it('owned plate rarity from its display: Crown V 8 = Royal, Editions take their class (§36 4b)', () => {
    const r = (d: string, isDefault = false) =>
      rarityOfDisplay(d, PLATE_TIERS_DEFAULTS, { isDefault });
    expect(r('V 8')).toBe('royal');
    expect(r('A 786')).toBe('royal');
    expect(r('D 1212')).toBe('rare');
    expect(r('A 4582')).toBe('rare'); // Classic, code A one step up
    expect(r('B 48271')).toBe('common');
    expect(r('A 007 · #23/100')).toBe('legendary'); // Heritage 00X (Epic), code A one step up
    expect(r('D 1212 · #2/50')).toBe('rare');
    expect(r('4235', true)).toBe('common');
    expect(r('')).toBe('common');
  });
});

describe('Plate Drop Day (#23, #26)', () => {
  const ladder = [
    { copies: 3, price: 100 },
    { copies: 2, price: 150 },
  ];

  it('ladderAt: the step a copy falls on, then sold out', () => {
    expect(ladderAt(ladder, 0, 5)).toMatchObject({
      step: 0,
      price: 100,
      leftAtPrice: 3,
    });
    expect(ladderAt(ladder, 2, 5)).toMatchObject({
      step: 0,
      price: 100,
      leftAtPrice: 1,
    });
    expect(ladderAt(ladder, 3, 5)).toMatchObject({
      step: 1,
      price: 150,
      leftAtPrice: 2,
    });
    expect(ladderAt(ladder, 5, 5)).toMatchObject({
      step: -1,
      price: null,
      leftAtPrice: 0,
    });
  });

  it('nextDropWindow: Sunday 8 PM GST for 72 h', () => {
    const cfg = PLATES_DEFAULTS.drop_day;
    // Thursday 19 Nov 2026 → Sunday 22 Nov 20:00 GST (16:00 UTC).
    expect(nextDropWindow(new Date('2026-11-19T12:00:00Z'), cfg)).toEqual({
      startsAt: new Date('2026-11-22T16:00:00Z'),
      endsAt: new Date('2026-11-25T16:00:00Z'),
    });
    expect(
      nextDropWindow(new Date('2026-11-22T16:00:00Z'), cfg).startsAt,
    ).toEqual(new Date('2026-11-22T16:00:00Z'));
    expect(
      nextDropWindow(new Date('2026-11-22T16:00:01Z'), cfg).startsAt,
    ).toEqual(new Date('2026-11-29T16:00:00Z'));
  });

  it('overlapsCarDrop: never over Thursday 8 PM GST', () => {
    const start = new Date('2026-11-22T16:00:00Z');
    const h = (n: number) => new Date(start.getTime() + n * 3600_000);
    expect(overlapsCarDrop(start, h(72))).toBe(false);
    expect(overlapsCarDrop(start, h(96))).toBe(false); // ends exactly at the car drop
    expect(overlapsCarDrop(start, h(97))).toBe(true);
  });
});
