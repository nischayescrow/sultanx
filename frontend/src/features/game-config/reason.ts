/**
 * BF68 item 7: what the reason box may hold. The APIs take at most 500
 * characters (config admin, A/B, catalog, notif, ranked activation: zod
 * `max(500)`); the game's anti-cheat and design-change routes take 1000 and
 * say so on their own dialog. When a GDD reference is asked for, it is joined
 * to the typed reason and the JOINED text is what the server counts.
 * Pure functions, no React, so the rule can be run on its own with node
 * (the frontend has no test runner).
 */
export const SERVER_REASON_MAX = 500;
/** The longest GDD reference the box takes. */
export const GDD_REF_MAX = 200;

const GDD_PREFIX = "GDD: ";
const SEPARATOR = " · ";

/** The text sent as the reason: typed reason and GDD reference, as the server stores it. */
export const joinReason = (typed: string, gddRef?: string): string => {
  const ref = gddRef?.trim();
  return ref ? [typed.trim(), `${GDD_PREFIX}${ref}`].filter(Boolean).join(SEPARATOR) : typed.trim();
};

/** The longest typed reason that still fits once the GDD reference is joined to it. */
export const typedReasonMax = (max: number, gddRef?: string): number => {
  const ref = gddRef?.trim();
  if (!ref) return max;
  return Math.max(0, max - (GDD_PREFIX.length + ref.length) - SEPARATOR.length);
};

/** True when the joined text fits the server's limit. */
export const reasonFits = (typed: string, gddRef: string | undefined, max: number): boolean =>
  joinReason(typed, gddRef).length <= max;
