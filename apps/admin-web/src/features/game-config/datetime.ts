/** ISO instant ↔ `datetime-local` input value (the browser's local time). */
export const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
};

export const fromLocalInput = (value: string) =>
  value ? new Date(value).toISOString() : "";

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
