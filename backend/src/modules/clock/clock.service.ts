import { Injectable } from '@nestjs/common';
import type { SeasonDef } from '@/modules/config/keys/season-calendar.schema';
import {
  riyadhDayKey,
  riyadhMonthKey,
  riyadhSeasonAt,
  riyadhSeasonBounds,
  riyadhSeasonIndex,
  riyadhStartOfDay,
  riyadhStartOfMonth,
  riyadhStartOfNextDay,
  riyadhStartOfNextMonth,
  riyadhStartOfWeek,
  riyadhWeekKey,
} from './clock.util';

/**
 * Server clock for daily caps, first-match-of-day, weekly payday, mission
 * weeks, Battle Pass months and seasons. Everything is Asia/Riyadh and based
 * on server time only; never pass device time in here.
 */
@Injectable()
export class ClockService {
  /** Current server instant. Tests override this with jest.spyOn. */
  now(): Date {
    return new Date();
  }

  dayKey(at: Date = this.now()): string {
    return riyadhDayKey(at);
  }

  weekKey(at: Date = this.now()): string {
    return riyadhWeekKey(at);
  }

  monthKey(at: Date = this.now()): string {
    return riyadhMonthKey(at);
  }

  startOfDay(at: Date = this.now()): Date {
    return riyadhStartOfDay(at);
  }

  startOfNextDay(at: Date = this.now()): Date {
    return riyadhStartOfNextDay(at);
  }

  startOfWeek(at: Date = this.now()): Date {
    return riyadhStartOfWeek(at);
  }

  startOfMonth(at: Date = this.now()): Date {
    return riyadhStartOfMonth(at);
  }

  startOfNextMonth(at: Date = this.now()): Date {
    return riyadhStartOfNextMonth(at);
  }

  /** 1-based season number on the `season_calendar` list; 0 before season 1. */
  seasonIndex(seasons: readonly SeasonDef[], at: Date = this.now()): number {
    return riyadhSeasonIndex(at, seasons);
  }

  /** The season containing `at` (id, start, months, passes); null before season 1. */
  seasonAt(
    seasons: readonly SeasonDef[],
    at: Date = this.now(),
  ): SeasonDef | null {
    return riyadhSeasonAt(at, seasons);
  }

  seasonBounds(
    index: number,
    seasons: readonly SeasonDef[],
  ): { start: Date; end: Date } {
    return riyadhSeasonBounds(index, seasons);
  }
}
