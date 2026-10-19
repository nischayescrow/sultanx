/**
 * Usernames taken from the sign-in provider (Authentication AU-R17), with
 * the P1 plan gap G-19 defaults: the first name cut to 16 characters; on a
 * collision `#` + 4 digits; no usable provider name → `Player#` + 7 digits.
 */
export const PROVIDER_NAME_MAX_CHARS = 16;
export const COLLISION_SUFFIX_DIGITS = 4;

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });

/**
 * Provider name → username base, or null when nothing usable is left.
 * Drops control and invisible format characters (incl. bidi marks), folds
 * whitespace and cuts at 16 user-visible characters so Arabic letters and
 * emoji are never split.
 */
export function cleanProviderName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const folded = raw
    .normalize('NFC')
    // Keep ZWNJ/ZWJ (U+200C/D): they join emoji sequences and some scripts.
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]|(?![\u200c\u200d])\p{Cf}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const cut = Array.from(segmenter.segment(folded), (s) => s.segment)
    .slice(0, PROVIDER_NAME_MAX_CHARS)
    .join('')
    .trim();
  return cut.length > 0 ? cut : null;
}

/** First usable name among the candidates (e.g. Google given_name, then name). */
export function firstProviderName(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const cleaned = cleanProviderName(candidate);
    if (cleaned) return cleaned;
  }
  return null;
}
