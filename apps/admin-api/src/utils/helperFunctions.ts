import { Language } from '@/types/common.type';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';

export function toDotNotation(
  obj: Record<string, any>,
  prefix = '',
): Record<string, any> {
  const result: Record<string, any> = {};

  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;

    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, toDotNotation(value, path));
    } else if (value !== undefined) {
      result[path] = value;
    }
  }

  return result;
}

export function FormateDate(dt: Date) {
  if (!dt) return null;

  const date = new Date(dt);

  const monthDate = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear());
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${monthDate}-${month}-${year} ${hours}:${minutes}`;
}

export function GetUTCDate(dt: Date): Date {
  const monthDate = dt.getDate();
  const month = dt.getMonth();
  const year = dt.getFullYear();

  return new Date(Date.UTC(year, month, monthDate));
}

export function ConvertMiliseconds(ms: number) {
  if (!ms || ms < 0) return '00:00:00';

  const hours = String(Math.floor(ms / (1000 * 60 * 60))).padStart(2, '0');
  const minutes = String(
    Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60)),
  ).padStart(2, '0');
  const seconds = String(Math.floor((ms % (1000 * 60)) / 1000)).padStart(
    2,
    '0',
  );

  return `${hours}:${minutes}:${seconds}`;
}

export function removeUndefined<T extends Record<string, any>>(
  data: T,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/** Escapes user text for use inside a Mongo `$regex`. */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function ConvertSeconds(s: number) {
  if (!s || s < 0) return '00:00:00';

  const hours = String(Math.floor(s / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const seconds = String(Math.floor(s % 60)).padStart(2, '0');

  return `${hours}:${minutes}:${seconds}`;
}

export function translate(fieldName: LocalizedText, lang: Language) {
  return fieldName[lang] ?? fieldName[process.env.DEFAULT_LANGUAGE!];
}
