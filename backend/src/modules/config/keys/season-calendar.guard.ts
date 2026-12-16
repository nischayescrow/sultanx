import { isDeepStrictEqual } from 'node:util';
import type { SeasonCalendarConfig } from './season-calendar.schema';

/** Error code of the started-season refusal (BF68 B1). */
export const SEASON_STARTED = 'SEASON_STARTED';

/**
 * BF68 B1 (ADM-41, "Live and past seasons are locked"): a season that has
 * started (its first month, Asia/Riyadh, is this month or earlier) cannot be
 * changed or removed. Only seasons that have not started yet may change, and
 * new ones may be added after the last. Returns one message per refused
 * season (empty = allowed). The whole record is locked, display name included,
 * as the page does.
 */
export function startedSeasonChanges(
  next: SeasonCalendarConfig,
  current: SeasonCalendarConfig,
  monthKey: string,
): string[] {
  const norm = (s: SeasonCalendarConfig['seasons'][number]) => ({
    ...s,
    name: s.name ?? null,
  });
  const after = new Map(next.seasons.map((s) => [s.id, s]));
  const issues: string[] = [];
  for (const season of current.seasons) {
    if (season.start > monthKey) continue;
    const now = after.get(season.id);
    if (!now) {
      issues.push(`season ${season.id}: a started season cannot be removed`);
    } else if (!isDeepStrictEqual(norm(season), norm(now))) {
      issues.push(`season ${season.id}: a started season cannot be changed`);
    }
  }
  return issues;
}
