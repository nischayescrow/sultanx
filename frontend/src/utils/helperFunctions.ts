import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
dayjs.extend(utc);

export function FormateDate(
  dt: Date,
  format?: "DD/MM/YYYY" | "YYYY/MM/DD" | "DD-MM-YYYY" | "FULL_DATE_STRING",
): string {
  if (!dt) return new Date(dt).toLocaleString();

  const iDate = new Date(dt);

  const date = String(iDate.getDate()).padStart(2, "0");
  const month = String(iDate.getMonth() + 1).padStart(2, "0");
  const year = String(iDate.getFullYear());
  const hours = String(iDate.getHours()).padStart(2, "0");
  const minutes = String(iDate.getMinutes()).padStart(2, "0");

  switch (format) {
    case "DD/MM/YYYY": {
      return `${date}/${month}/${year}`;
    }
    case "YYYY/MM/DD": {
      return `${year}/${month}/${date}`;
    }
    case "DD-MM-YYYY": {
      return `${date}-${month}-${year}`;
    }
    case "FULL_DATE_STRING": {
      return `${date}-${month}-${year} ${hours}:${minutes} ${parseInt(hours) < 12 ? "AM" : "PM"}`;
    }
    default: {
      return new Date(dt).toLocaleString();
    }
  }
}

export function CapitalizeIt(str: string) {
  if (!str) return null;

  return `${str[0].toUpperCase()}${str.slice(1)}`;
}

export function SetUTCAtStart(date: string | Date) {
  return dayjs(new Date(date ?? Date.now()))
    .startOf("day")
    .utc()
    .toDate();
}

export function ConvertSeconds(s: number) {
  if (!s || s < 0) return "00:00:00";

  const hours = String(Math.floor(s / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const seconds = String(Math.floor(s % 60)).padStart(2, "0");

  return `${hours}:${minutes}:${seconds}`;
}
