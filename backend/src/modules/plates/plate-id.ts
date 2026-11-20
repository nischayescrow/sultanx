import { BadRequestException } from '@nestjs/common';
import {
  PLATE_COUNTRY_CODES,
  type PlateCountry,
} from '../player-inventory/plate-country';

/**
 * A plate ID (Number Plate Economy #1, #5): GCC country + code letter (A–Z)
 * + number (1–5 digits, leading zeros count). Crown names (KING, SULTAN)
 * have no code letter. "UAE · D 1212" and "KSA · D 1212" are two plates.
 */
export interface PlateRef {
  country: PlateCountry;
  /** A–Z; '' only for a Crown name plate. */
  code: string;
  /** '07', '1212' … or a Crown name ('KING'). */
  number: string;
}

export interface PlateIdView extends PlateRef {
  /** Registry key: `UAE:A:1212` (unique per plate ID). */
  key: string;
  /** "A 1212" (English digits; the client draws the country look). */
  display: string;
}

const CODE = /^[A-Z]$/;
const DIGITS = /^\d{1,5}$/;
const NAME = /^[A-Z]{2,12}$/;

export const isName = (n: string) => NAME.test(n);

/** A query/body value as text: strings and numbers only, else ''. */
export const text = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';

export function plateKey(p: PlateRef): string {
  return `${p.country}:${p.code}:${p.number}`;
}

export function plateDisplay(p: Pick<PlateRef, 'code' | 'number'>): string {
  return p.code ? `${p.code} ${p.number}` : p.number;
}

export function view(p: PlateRef): PlateIdView {
  return { ...p, key: plateKey(p), display: plateDisplay(p) };
}

/** Normalises and validates client input; 400 `BAD_PLATE` otherwise. */
export function parsePlate(input: {
  country?: unknown;
  code?: unknown;
  number?: unknown;
}): PlateIdView {
  const country = text(input.country).trim().toUpperCase() as PlateCountry;
  const code = text(input.code).trim().toUpperCase();
  const number = text(input.number).trim().toUpperCase();
  const bad = (message: string) =>
    new BadRequestException({ code: 'BAD_PLATE', message });
  if (!PLATE_COUNTRY_CODES.includes(country)) {
    throw bad(`country: one of ${PLATE_COUNTRY_CODES.join(', ')}`);
  }
  if (DIGITS.test(number)) {
    if (!CODE.test(code)) throw bad('code: one letter A–Z');
    return view({ country, code, number });
  }
  if (NAME.test(number) && code === '') {
    return view({ country, code, number });
  }
  throw bad('number: 1–5 digits (numbers only, no free text)');
}

/** `UAE:A:1212` → PlateIdView (null when malformed). */
export function fromKey(key: string): PlateIdView | null {
  const [country, code, number] = key.split(':');
  try {
    const v = parsePlate({ country, code, number });
    return v.key === key ? v : null;
  } catch {
    return null;
  }
}
