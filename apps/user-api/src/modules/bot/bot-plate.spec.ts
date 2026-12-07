import { PLATE_COUNTRY_CODES } from '@/modules/player-inventory/plate-country';
import { botPlatesForMatch, botPlateText, randomBotPlate } from './bot-plate';

describe('bot plates (Number Plate Economy #30, BF8)', () => {
  it('is a shop-style plate: GCC country, code letter A–Z, 5-digit number', () => {
    for (let i = 0; i < 500; i++) {
      const p = randomBotPlate();
      expect(PLATE_COUNTRY_CODES).toContain(p.country);
      expect(p.code).toMatch(/^[A-Z]$/);
      expect(p.number).toMatch(/^[1-9]\d{4}$/);
      expect(botPlateText(p)).toMatch(/^[A-Z] \d{5}$/);
    }
  });

  it('covers every country and the ends of the code and number ranges', () => {
    const lowest = randomBotPlate(() => 0);
    expect(lowest).toEqual({ country: 'UAE', code: 'A', number: '10000' });
    const highest = randomBotPlate((n) => n - 1);
    expect(highest).toEqual({ country: 'OMN', code: 'Z', number: '99999' });
  });

  it('never repeats a plate inside one match', () => {
    // a picker that returns the same plate twice before moving on
    const seq = [0, 0, 0, 0, 0, 0, 1, 1, 1];
    let i = 0;
    const plates = botPlatesForMatch(2, () => seq[i++] ?? 2);
    expect(plates).toHaveLength(2);
    expect(botPlateText(plates[0])).toBe('A 10000');
    expect(`${plates[1].country} ${botPlateText(plates[1])}`).toBe(
      'KSA B 10001',
    );
  });

  it('is random between matches (not tied to the bot slot)', () => {
    const seen = new Set(
      Array.from({ length: 50 }, () => {
        const [p] = botPlatesForMatch(1);
        return `${p.country}:${botPlateText(p)}`;
      }),
    );
    expect(seen.size).toBeGreaterThan(45);
  });
});
