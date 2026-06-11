export function toDotNotation(
  obj: Record<string, any>,
  prefix = '',
): Record<string, any> {
  const result: Record<string, any> = {};

  for (const [key, value] of Object.entries(obj)) {
    const newKey = prefix ? `${prefix}.${key}` : key;

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, toDotNotation(value, newKey));
    } else {
      result[newKey] = value;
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

export function ConvertSeconds(s: number) {
  if (!s || s < 0) return '00:00:00';

  const hours = String(Math.floor(s / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const seconds = String(Math.floor(s % 60)).padStart(2, '0');

  return `${hours}:${minutes}:${seconds}`;
}

export function GetCurrentWeek(startDate: Date, endDate: Date) {
  const TODAY = new Date();
  TODAY.setUTCHours(0, 0, 0, 0);

  let weekStartAt: Date = new Date(startDate),
    weekEndAt: Date = new Date(startDate);

  for (let i = new Date(startDate); i <= endDate; i.setDate(i.getDate() + 7)) {
    weekStartAt = new Date(i);
    weekEndAt = new Date(i);
    weekEndAt.setDate(i.getDate() + 6);

    if (TODAY >= weekStartAt && TODAY <= weekEndAt) {
      break;
    }
  }

  return { weekStartAt, weekEndAt };
}

export function GetRiyadhDate(date: Date): Date {
  const riyadhString = date.toLocaleString('en-SA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });

  return new Date(riyadhString);
}

export const removeUndefined = (data: Record<string, any>) => {
  Object.keys(data).forEach((key) => {
    if (data[key] === undefined) {
      delete data[key];
    }
  });

  return data;
};

export function GetUTCDate(dt: Date): Date {
  const monthDate = dt.getDate();
  const month = dt.getMonth();
  const year = dt.getFullYear();

  return new Date(Date.UTC(year, month, monthDate));
}
