export function toDotNotation(
  obj: Record<string, any>,
  prefix = '',
  visited = new WeakSet(),
): Record<string, any> {
  const result: Record<string, any> = {};

  if (visited.has(obj)) {
    return result;
  }

  visited.add(obj);

  for (const [key, value] of Object.entries(obj)) {
    const newKey = prefix ? `${prefix}.${key}` : key;

    if (value && typeof value === 'object' && value.constructor === Object) {
      Object.assign(result, toDotNotation(value, newKey, visited));
    } else {
      if (value !== undefined) result[newKey] = value;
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

export function removeUndefined<T extends Record<string, any>>(
  data: T,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

export function GetUTCDate(dt: Date): Date {
  const monthDate = dt.getDate();
  const month = dt.getMonth();
  const year = dt.getFullYear();

  return new Date(Date.UTC(year, month, monthDate));
}

export function BuildSelectStr(
  fields: string | undefined,
  allowedFields: string[],
): string | undefined {
  if (!fields) return undefined;

  return fields
    .split(',')
    .map((f) => f.trim())
    .filter((f) => allowedFields.includes(f))
    .join(' ');
}

export function BuildProjArr(
  fields: string | undefined,
  allowedFields: string[],
): Record<string, string> {
  if (!fields) return {};

  return fields
    .split(',')
    .map((f) => f.trim())
    .filter((f) => allowedFields.includes(f))
    .reduce((acc, f) => {
      acc[f] = 1;
      return acc;
    }, {});
}
