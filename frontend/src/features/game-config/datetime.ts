/*
 * BF68 item 11: the admin enters and shows every game time on the Riyadh clock.
 * The old browser-time helpers (toLocalInput / fromLocalInput) are gone; nothing used them.
 */

/** The game's server clock is Asia/Riyadh (UTC+3, no daylight saving). */
const RIYADH_MS = 3 * 3_600_000;

/** ISO instant ↔ `datetime-local` input value on the Riyadh clock. */
export const toRiyadhInput = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t + RIYADH_MS).toISOString().slice(0, 16);
};

export const fromRiyadhInput = (value: string) => {
  const t = Date.parse(`${value}:00.000Z`);
  return Number.isNaN(t) ? "" : new Date(t - RIYADH_MS).toISOString();
};

/**
 * What a Riyadh `datetime-local` box means when the admin edits it (BF68):
 * `null` = the box was emptied; `undefined` = a value Date can't hold (e.g. a
 * 5-digit year), so the edit is ignored; otherwise the ISO instant.
 * `fromRiyadhInput` answers "" for both of the first two, so they are told apart here.
 */
export const readRiyadhBox = (value: string): string | null | undefined =>
  value ? fromRiyadhInput(value) || undefined : null;

/** HTTP status of an axios error, if any. */
export const httpStatus = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status;

const RIYADH_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Riyadh",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** An instant as "25 Nov 2026, 14:00 Riyadh" (N3: every admin time is labelled Riyadh, UTC+3). */
export const fmtRiyadh = (iso: string | null | undefined) =>
  iso ? `${RIYADH_FMT.format(new Date(iso))} Riyadh` : "—";

/** The Riyadh calendar day of an instant (yyyy-mm-dd). */
export const riyadhDay = (iso: string) => toRiyadhInput(iso).slice(0, 10);
