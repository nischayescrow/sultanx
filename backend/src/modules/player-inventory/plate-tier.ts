import type { PlateTiersConfig } from '@/modules/config/keys/plate-tiers.schema';

/**
 * The plate card's one tag word (Number Plate Economy #29): Crown (auction
 * plates), Edition (a numbered drop copy), Default (the shared 4235), else the
 * shop class from the Plate Tiers sheet.
 */
export type PlateTag =
  | 'Crown'
  | 'Edition'
  | 'Default'
  | 'Prestige'
  | 'Heritage'
  | 'Short'
  | 'Pattern'
  | 'Classic'
  | 'Standard';

/** "A 1212" → { code: 'A', number: '1212' }; "4235" / "KING" → no code. */
export function splitPlate(display: string): { code: string; number: string } {
  const d = display.trim();
  const m = /^([A-Za-z]{1,2}) +(\S.*)$/.exec(d);
  return m
    ? { code: m[1].toUpperCase(), number: m[2].trim() }
    : { code: '', number: d };
}

const repeat = (n: string) => [...n].every((c) => c === n[0]);

function step(n: string): boolean {
  let up = true;
  let down = true;
  for (let i = 1; i < n.length; i++) {
    const d = n.charCodeAt(i) - n.charCodeAt(i - 1);
    up &&= d === 1;
    down &&= d === -1;
  }
  return up || down;
}

const mirror = (n: string) => n === [...n].reverse().join('');

/** Pairs: 1212 (ABAB) or 1122 (AABB). */
const pair = (n: string) =>
  n.length === 4 &&
  ((n[0] === n[2] && n[1] === n[3]) || (n[0] === n[1] && n[2] === n[3]));

function crown(code: string, n: string, cfg: PlateTiersConfig): boolean {
  const c = cfg.crown;
  if (n.length <= c.max_digits) return true;
  // A 1111 … A 9999 (A 0000 is not on the list)
  if (
    c.code_a_repeats &&
    code === 'A' &&
    n.length === 4 &&
    repeat(n) &&
    n[0] !== '0'
  ) {
    return true;
  }
  return c.headline.includes(`${code} ${n}`);
}

function heritage(n: string, cfg: PlateTiersConfig): boolean {
  const h = cfg.heritage;
  if (n.length === 4) {
    const year = Number(n);
    if (
      n[0] !== '0' &&
      year >= h.hijri_years.from &&
      year <= h.hijri_years.to
    ) {
      return true;
    }
  }
  if (h.national_days.includes(n) || h.founding_years.includes(n)) return true;
  if (h.dialling_codes.includes(n)) return true;
  if (n.length === 4 && n[0] === '0' && h.dialling_codes.includes(n.slice(1))) {
    return true;
  }
  // 00X: 001…00N and 0001…000N
  const zeros = n.length - 1;
  if ((zeros === 2 || zeros === 3) && /^0+[1-9]$/.test(n)) {
    return Number(n) <= h.zero_prefixed_max;
  }
  return false;
}

/**
 * Works out a plate's tag from its ID (country + code + number); it is never
 * stored on the plate. A number takes its highest matching class: Crown ›
 * Prestige › Heritage › Short › Pattern › Classic › Standard. Free text that
 * is not a Crown name has no tag (null); plates are numbers only.
 */
export function plateTag(
  display: string | null | undefined,
  cfg: PlateTiersConfig,
  opts: { isDefault?: boolean } = {},
): PlateTag | null {
  if (opts.isDefault) return 'Default';
  const d = (display ?? '').trim();
  if (!d) return null;
  if (d.includes('#')) return 'Edition';
  const { code } = splitPlate(d);
  let { number: n } = splitPlate(d);
  const dot = n.indexOf('·');
  if (dot > 0) n = n.slice(0, dot).trim();

  if (!/^\d+$/.test(n)) {
    return cfg.crown.names.includes(n.toUpperCase()) ? 'Crown' : null;
  }
  if (crown(code, n, cfg)) return 'Crown';
  if (
    (n.length === 3 && (repeat(n) || step(n))) ||
    (n.length === 4 && code !== 'A' && repeat(n))
  ) {
    return 'Prestige';
  }
  if (heritage(n, cfg)) return 'Heritage';
  if (n.length === 3) return 'Short';
  if ((n.length === 4 || n.length === 5) && (pair(n) || step(n) || mirror(n))) {
    return 'Pattern';
  }
  if (n.length === 4) return 'Classic';
  return 'Standard';
}
