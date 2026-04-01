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
