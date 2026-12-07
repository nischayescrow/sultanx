/** Shared helpers (were part of the retired admin push feature; M07 moved pushes to DriftGame). */

/** DD/MM/YYYY, HH:MM:SS AM/PM in the admin's local time. */
export const formatPushDate = (
  value?: string | Date | null,
  empty = "—",
) => {
  if (value == null || value === "") return empty;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return empty;
  const pad = (part: number) => String(part).padStart(2, "0");
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 || 12;
  const meridiem = hours24 < 12 ? "AM" : "PM";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}, ${pad(hours12)}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${meridiem}`;
};

export const apiError = (error: unknown): string => {
  const e = error as { response?: { data?: { message?: unknown } }; message?: string } | null;
  const message = e?.response?.data?.message;
  if (Array.isArray(message)) return String(message[0]);
  return (typeof message === "string" && message) || e?.message || "Request failed";
};
