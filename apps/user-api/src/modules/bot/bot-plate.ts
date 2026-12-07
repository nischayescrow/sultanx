import { randomInt } from 'node:crypto';
import {
  PLATE_COUNTRY_CODES,
  type PlateCountry,
} from '@/modules/player-inventory/plate-country';

/**
 * A bot's plate (Number Plate Economy #30): a random shop-style plate, a GCC
 * country, a code letter (A–Z) and a 5-digit number, fixed for the match and
 * the same on every client (the server picks it at the lease and every
 * client reads it from the match). Display only: not a real plate, never
 * owned or sold.
 */
export interface BotPlate {
  country: PlateCountry;
  code: string;
  number: string;
}

/** `pick(n)` = a random integer in [0, n). */
export function randomBotPlate(
  pick: (n: number) => number = (n) => randomInt(0, n),
): BotPlate {
  return {
    country: PLATE_COUNTRY_CODES[pick(PLATE_COUNTRY_CODES.length)],
    code: String.fromCharCode(65 + pick(26)),
    number: String(10_000 + pick(90_000)),
  };
}

/** The plate as the shop writes it: 'B 48271'. */
export function botPlateText(plate: BotPlate): string {
  return `${plate.code} ${plate.number}`;
}

/** `count` plates for one match, no two alike. */
export function botPlatesForMatch(
  count: number,
  pick?: (n: number) => number,
): BotPlate[] {
  const out: BotPlate[] = [];
  const seen = new Set<string>();
  while (out.length < count) {
    const plate = randomBotPlate(pick);
    const key = `${plate.country}:${botPlateText(plate)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(plate);
  }
  return out;
}
