import { randomBytes } from 'node:crypto';

/** Crockford base32 (no I, L, O, U), as used by ULID. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MAX_TIME = 2 ** 48 - 1;

/** Matches the contract's `Ulid` type. */
export const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/**
 * 26-char ULID: 48-bit millisecond time + 80 random bits, sortable by time.
 * `at` must be server time (never device time).
 */
export function ulid(at: Date = new Date()): string {
  let time = at.getTime();
  if (!Number.isInteger(time) || time < 0 || time > MAX_TIME) {
    throw new Error('ULID time out of range');
  }
  let out = '';
  for (let i = 0; i < 10; i++) {
    out = ALPHABET[time % 32] + out;
    time = Math.floor(time / 32);
  }

  // 80 random bits → 16 chars of 5 bits each.
  const bytes = randomBytes(10);
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  return out;
}

/** Millisecond timestamp encoded in a ULID. */
export function ulidTime(id: string): number {
  let time = 0;
  for (const ch of id.slice(0, 10)) {
    time = time * 32 + ALPHABET.indexOf(ch);
  }
  return time;
}
