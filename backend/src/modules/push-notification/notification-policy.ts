import { findCatalogItem, isCapExempt } from './notification-catalog';
import { SendSkipReason } from './schemas/notification-send-log.schema';
import { RecentSend } from './repositories/notification-send-log.repository';

export type ZoneClock = {
  minutes: number;
  dayStart: Date;
  weekStart: Date;
};

const WEEKDAY: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export const isTimeZone = (value: string) => {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

export const clockMinutes = (value: string) => {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};

/** A window that passes midnight, such as 23:00–09:00, stays open across the boundary. */
export const inClockWindow = (minutes: number, start: number, end: number) => {
  if (start === end) return false;
  if (start < end) return minutes >= start && minutes < end;
  return minutes >= start || minutes < end;
};

const zoneOffsetMinutes = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const read = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
  return Math.round((asUtc - date.getTime()) / 60000);
};

export const zoneClock = (now: Date, timeZone: string): ZoneClock => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(now);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = Number(read('hour')) % 24;
  const minute = Number(read('minute'));
  const utcMidnight = Date.UTC(
    Number(read('year')),
    Number(read('month')) - 1,
    Number(read('day')),
    0,
    0,
    0,
  );
  const offset = zoneOffsetMinutes(new Date(utcMidnight), timeZone);
  const dayStart = new Date(utcMidnight - offset * 60000);
  const weekday = WEEKDAY[read('weekday')] ?? 0;
  const mondayOffset = weekday === 0 ? 6 : weekday - 1;
  return {
    minutes: hour * 60 + minute,
    dayStart,
    weekStart: new Date(dayStart.getTime() - mondayOffset * 24 * 60 * 60 * 1000),
  };
};

export type PolicySettings = {
  dailyCap: number;
  weeklyCap: number;
  quietStart: string;
  quietEnd: string;
  ramadanStart: Date | null;
  ramadanEnd: Date | null;
  ramadanWindowStart: string;
  ramadanWindowEnd: string;
  fallbackTimezone: string;
  dropNight: Date | null;
  seasonEnd: Date | null;
};

/** Lower number is a higher band. Transactional is 0 and is cap-exempt. */
const priorityBand = (ntId: string | null) => {
  const catalog = ntId ? findCatalogItem(ntId) : null;
  if (!catalog) return 2;
  if (catalog.capExempt) return 0;
  if (catalog.priority === 'P0') return 1;
  if (catalog.priority === 'P1') return 2;
  return 3;
};

const sameWeek = (left: Date, right: Date, timeZone: string) =>
  zoneClock(left, timeZone).weekStart.getTime() ===
  zoneClock(right, timeZone).weekStart.getTime();

export type PolicyDecision = {
  skipReason: SendSkipReason | null;
  usedFallbackZone: boolean;
};

export const decideSend = (
  now: Date,
  ntId: string | null,
  history: RecentSend[],
  settings: PolicySettings,
  /** Template variants the campaign sends (A/B); some types exempt only certain variants. */
  variants: string[] = [],
): PolicyDecision => {
  const zone = isTimeZone(settings.fallbackTimezone)
    ? settings.fallbackTimezone
    : 'Asia/Riyadh';
  const clock = zoneClock(now, zone);
  const catalog = ntId ? findCatalogItem(ntId) : null;
  const exempt = variants.length
    ? variants.every((variant) => isCapExempt(ntId, variant))
    : isCapExempt(ntId);
  const overlapWeek =
    settings.dropNight != null &&
    settings.seasonEnd != null &&
    sameWeek(settings.dropNight, now, zone) &&
    sameWeek(settings.seasonEnd, now, zone);
  const weeklyCap = overlapWeek
    ? Math.max(settings.weeklyCap, 8)
    : settings.weeklyCap;

  if (
    inClockWindow(
      clock.minutes,
      clockMinutes(settings.quietStart || '23:00'),
      clockMinutes(settings.quietEnd || '09:00'),
    )
  ) {
    return { skipReason: 'quiet-hours', usedFallbackZone: true };
  }

  if (
    !exempt &&
    settings.ramadanStart &&
    settings.ramadanEnd &&
    now.getTime() >= settings.ramadanStart.getTime() &&
    now.getTime() <= settings.ramadanEnd.getTime() &&
    !inClockWindow(
      clock.minutes,
      clockMinutes(settings.ramadanWindowStart || '19:30'),
      clockMinutes(settings.ramadanWindowEnd || '23:30'),
    )
  ) {
    return { skipReason: 'ramadan', usedFallbackZone: true };
  }

  const dedupeMs = (catalog?.daily ? 20 : 72) * 60 * 60 * 1000;
  const dedupeSince = now.getTime() - dedupeMs;
  if (
    ntId &&
    history.some(
      (row) => row.ntId === ntId && row.at.getTime() >= dedupeSince,
    )
  ) {
    return { skipReason: 'duplicate', usedFallbackZone: true };
  }

  if (!exempt) {
    const fourHours = now.getTime() - 4 * 60 * 60 * 1000;
    const band = priorityBand(ntId);
    const blocked = history.some(
      (row) =>
        !row.capExempt &&
        row.at.getTime() >= fourHours &&
        priorityBand(row.ntId) <= band,
    );
    if (blocked) {
      return { skipReason: 'collision', usedFallbackZone: true };
    }

    const dayCount = history.filter(
      (row) => !row.capExempt && row.at.getTime() >= clock.dayStart.getTime(),
    ).length;
    const weekCount = history.filter(
      (row) => !row.capExempt && row.at.getTime() >= clock.weekStart.getTime(),
    ).length;
    if (dayCount >= settings.dailyCap || weekCount >= weeklyCap) {
      return { skipReason: 'cap', usedFallbackZone: true };
    }
  }

  return { skipReason: null, usedFallbackZone: true };
};
