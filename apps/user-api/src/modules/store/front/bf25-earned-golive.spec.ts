import { earnedEditionsSchema } from '../../config/keys/earned-editions.schema';
import { earnedCodes, earnedLive, earnedOverlay } from './earned-editions';

/** BF25 · NT-022: an Earned Edition row can be scheduled (`golive_at`). */

const GOLIVE = '2027-02-10T12:00:00.000Z';
const ROW = { item: 'TRL-005', price_rc: 7500, golive_at: GOLIVE };

describe('BF25 earned_editions golive_at', () => {
  it('optional ISO instant on a row', () => {
    expect(earnedEditionsSchema.safeParse({ items: [ROW] }).success).toBe(true);
    expect(
      earnedEditionsSchema.safeParse({
        items: [{ item: 'TRL-005', price_rc: 7500 }],
      }).success,
    ).toBe(true);
    expect(
      earnedEditionsSchema.safeParse({
        items: [{ ...ROW, golive_at: 'next Tuesday' }],
      }).success,
    ).toBe(false);
  });

  it('the store sells it as an Earned Edition from golive (no value = live)', () => {
    const before = new Date('2027-02-10T11:59:00Z');
    const after = new Date('2027-02-10T12:00:00Z');
    expect(earnedLive(ROW, before)).toBe(false);
    expect(earnedLive(ROW, after)).toBe(true);
    expect(earnedLive({ item: 'TRL-005', price_rc: 7500 }, before)).toBe(true);
    expect(earnedOverlay({ items: [ROW] }, before).has('TRL-005')).toBe(false);
    expect(earnedOverlay({ items: [ROW] }, after).get('TRL-005')).toMatchObject(
      {
        earnedEdition: true,
        priceRc: 7500,
        priceRg: null,
      },
    );
  });

  it('the deal guard and the inventory tag still see a scheduled row', () => {
    expect(earnedCodes({ items: [ROW] }).has('TRL-005')).toBe(true);
  });
});
