import {
  currentDrop,
  DAY_MS,
  GST_OFFSET_MS,
  gstInstant,
  nextDrop,
  type DropDef,
} from './store-calendar';
import { AB_DROP_HOUR_PARAM } from '../../config/keys/ab.schema';

/**
 * BF26 EX-011 "Drop go-live hour" (A/B Specs: A Thu 20:00 GST, B Thu 21:00
 * GST; switchback over 4 drops, unit = country × drop). For one Captain's
 * country, each test drop opens on its own GST day at its arm's hour
 * (`store.drop_hour_gst`); other drops keep their time.
 *
 * `hours`: drop id → the arm's go-live hour, only for drops whose arm sets
 * one (the control arm sets nothing and keeps the live time).
 */
export function armDrops(
  drops: readonly DropDef[],
  hours: ReadonlyMap<string, number>,
): DropDef[] {
  return drops.map((d) => {
    const h = hours.get(d.id);
    // BF80: an earlier-car week is not a new drop: EX-011 never moves it.
    if (h === undefined || d.featured) return d;
    const day = new Date(Date.parse(d.at) + GST_OFFSET_MS)
      .toISOString()
      .slice(0, 10);
    return { ...d, at: gstInstant(day, h).toISOString() };
  });
}

/**
 * The go-live hours a country's switchback arms set, by drop id (an arm with
 * no `store.drop_hour_gst` keeps the live time). Shared by the Store and the
 * NT-010 push so both open at the same instant (Maulik §89 #1).
 */
export function armHoursOf(
  arms: ReadonlyMap<string, { arm: { params: Record<string, unknown> } }>,
): Map<string, number> {
  const hours = new Map<string, number>();
  for (const [dropId, { arm }] of arms) {
    const h = arm.params[AB_DROP_HOUR_PARAM];
    if (typeof h === 'number') hours.set(dropId, h);
  }
  return hours;
}

/** The drop whose live go-live is within 12 h of `around` (an NT-010 run), or null. */
export function dropNear(
  drops: readonly DropDef[],
  around: Date,
): DropDef | null {
  let best: DropDef | null = null;
  let gap = Infinity;
  for (const d of drops) {
    const g = Math.abs(Date.parse(d.at) - around.getTime());
    if (g <= DAY_MS / 2 && g < gap) {
      best = d;
      gap = g;
    }
  }
  return best;
}

/**
 * The weekly opening hour (GST) for this Captain now: a test drop's week
 * turns over at its arm's hour, from the day of that drop (so at 20:30 on a
 * 21:00 drop day the old week still runs) until the next drop; otherwise the
 * live `drop_hour_gst`.
 */
export function armWeekHour(
  drops: readonly DropDef[],
  hours: ReadonlyMap<string, number>,
  now: Date,
  liveHour: number,
): number {
  const next = nextDrop(drops, now);
  if (
    next &&
    hours.has(next.id) &&
    Date.parse(next.at) - now.getTime() < DAY_MS
  ) {
    return hours.get(next.id)!;
  }
  const cur = currentDrop(drops, now);
  if (cur && hours.has(cur.drop.id)) return hours.get(cur.drop.id)!;
  return liveHour;
}
