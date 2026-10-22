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

/** HTTP status of an axios error, if any. */
export const httpStatus = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status;
