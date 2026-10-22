import * as z from 'zod';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';

/** Admin text in both languages; `ar` is null until Phase 2 adds Arabic. */
export interface LocalizedText {
  en: string;
  ar: string | null;
}

/**
 * Phase 1 is English only (admin decision 2026-10-22): `ar` is optional in
 * every config text. Missing or blank `ar` is stored as null.
 */
export function optionalArabic(max: number) {
  return z.preprocess(
    (value) =>
      value === undefined || (typeof value === 'string' && !value.trim())
        ? null
        : value,
    z.string().trim().min(1).max(max).nullable(),
  );
}

/** `{ en, ar }` with `en` required and `ar` optional (see `optionalArabic`). */
export function localizedText(max: number) {
  return z.strictObject({
    en: z.string().trim().min(1).max(max),
    ar: optionalArabic(max),
  });
}

/** The text in `lang`; Arabic falls back to English while `ar` is empty. */
export function pickText(text: LocalizedText, lang: Language): string;
export function pickText(
  text: LocalizedText | null | undefined,
  lang: Language,
): string | null;
export function pickText(
  text: LocalizedText | null | undefined,
  lang: Language,
): string | null {
  if (!text) return null;
  return lang === Language.ARABIC && text.ar ? text.ar : text.en;
}
