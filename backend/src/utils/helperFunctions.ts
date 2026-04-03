import { LeaderboardPeriod } from 'src/modules/leaderboard/schemas/leaderboard.schema';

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
