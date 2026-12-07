import type { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import type { LxpBoostView } from '@/modules/lxp-boost/types/lxp-boost.types';
import type {
  CalendarDay,
  DayState,
  WeekSource,
} from '../calendar/daily-calendar';

export interface DailyItemView {
  item_id: string;
  /** In the player's language; English until the AR name exists. */
  name: string;
  exclusive: boolean;
  /** Legacy catalog row the client can render today; null until mapped. */
  asset_type: AssetType | null;
  asset_id: number | null;
}

/** Day 5: a free rental of the week's Thursday drop car (DR R15). */
export interface DailyRentalView {
  /** Catalog id of the drop car (CAR-###). */
  car_id: string;
  /** Rental length; the timer starts on first drive. */
  minutes: number;
}

/** `data` of `POST /reward/claim` (and the legacy GET). */
export interface DailyClaimView {
  claim_id: string;
  day_key: string;
  day: CalendarDay;
  /** ISO week `YYYY-Www` of the claimed day (MF4; was `rotation_week`). */
  iso_week: string | null;
  claimed_at: string;
  /** First-ever claim: show the FTU-06 notification pre-prompt (NT-032). */
  first_claim: boolean;
  /**
   * Always false since M04: a repeat claim the same day is 400
   * DAILY_REWARD_LOCKED. Kept for clients that read it.
   */
  idempotent_replay: boolean;
  rc: {
    base: number;
    granted: number;
    prosperity_index: number | null;
    transaction_id: string | null;
  } | null;
  lxp_boost: {
    multiplier: number;
    starts_at: string;
    ends_at: string;
  } | null;
  item:
    | (DailyItemView & {
        /**
         * granted; pending_catalog until the PREFIX-### catalog exists;
         * already_owned when the player already earned it (not granted again).
         */
        status: 'granted' | 'pending_catalog' | 'already_owned';
      })
    | null;
  /**
   * Day 5 rental. `pending_rental_system` until the rental system (M17)
   * grants it; `use_by` = the Monday reset.
   */
  rental:
    | (DailyRentalView & {
        use_by: string;
        status: 'pending_rental_system' | 'granted';
      })
    | null;
}

export interface DailyCalendarDayView {
  day: CalendarDay;
  /** Asia/Riyadh date of this day in the current week. */
  day_key: string;
  state: DayState;
  rc: number | null;
  lxp_boost: { multiplier: number; duration_s: number } | null;
  item: DailyItemView | null;
  rental: DailyRentalView | null;
  /** Set when the player claimed this day. */
  claim_id: string | null;
}

/** `data` of `GET /reward/calendar` (LOB-03). */
export interface DailyCalendarView {
  server_time: string;
  /** Today in Asia/Riyadh and its calendar day (Mon = 1). */
  today_key: string;
  today: CalendarDay;
  /** Next Asia/Riyadh midnight: the daily reset (DR R2, H-#2). */
  reset_at: string;
  /** Monday of the current week (Asia/Riyadh) and its ISO week. */
  week_start: string;
  iso_week: string;
  /**
   * False when live-ops set no Day 3/5/7 items for this week: those days are
   * LOCKED with no item (fixed days only, MF4).
   */
  has_weekly_items: boolean;
  first_claim_done: boolean;
  /** The LXP boost running now (LOB-04 pill); the highest one (H-#15). */
  active_lxp_boost: LxpBoostView | null;
  days: DailyCalendarDayView[];
}

/** One row of `GET /reward/admin/weeks` (ADM-44 week list). */
export interface DailyWeekScheduleRow {
  iso_week: string;
  week_start: string;
  /** The week running now on the server clock. */
  current: boolean;
  source: WeekSource;
  launch_week: number | null;
  day3: { item_id: string; name: string } | null;
  /** Day 5 rental: `car_id` null = no drop car set (no Day 5 reward). */
  day5: { car_id: string | null; minutes: number } | null;
  day7: { item_id: string; name: string } | null;
  /** Set when the week has no items, or no drop car for Day 5. */
  warning: string | null;
}
