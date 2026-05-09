export function FormateDateFull(dt: Date) {
  if (!dt) return null;

  const date = new Date(dt);

  const monthDate = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${monthDate}-${month}-${year} ${hours}:${minutes} ${parseInt(hours) < 12 ? "AM" : "PM"}`;
}

export function FormateDate(dt: Date) {
  if (!dt) return null;

  const date = new Date(dt);

  const monthDate = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());

  return `${monthDate}-${month}-${year}`;
}

export function CapitalizeIt(str: string) {
  if (!str) return null;

  return `${str[0].toUpperCase()}${str.slice(1)}`;
}
