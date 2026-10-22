import type { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import type { LxpBoostView } from '@/modules/lxp-boost/types/lxp-boost.types';
import type { CalendarDay, DayState } from '../calendar/daily-calendar';

export interface DailyItemView {
  item_id: string;
  /** In the player's language; English until the AR name exists. */
  name: string;
  exclusive: boolean;
  /** Legacy catalog row the client can render today; null until mapped. */
  asset_type: AssetType | null;
  asset_id: number | null;
}

/** `data` of `POST /reward/claim` (and the legacy GET). */
export interface DailyClaimView {
  claim_id: string;
  day_key: string;
  day: CalendarDay;
  rotation_week: number | null;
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
         * already_owned when an earlier rotation loop gave it (not granted again).
         */
        status: 'granted' | 'pending_catalog' | 'already_owned';
      })
    | null;
}

export interface DailyCalendarDayView {
  day: CalendarDay;
  /** Asia/Riyadh date of this day in the shown week; null in preview mode. */
  day_key: string | null;
  state: DayState;
  rc: number | null;
  lxp_boost: { multiplier: number; duration_s: number } | null;
  item: DailyItemView | null;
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
  /** Rotation week of the current calendar week; null before the anchor is set. */
  rotation_week: number | null;
  /** Week shown in `days` (the selector value); null = the current week. */
  selected_week: number | null;
  /** Rotation weeks in the data (the selector range). */
  weeks_available: number;
  /**
   * True when the selected week has no calendar dates yet (no anchor):
   * content preview only, every day LOCKED.
   */
  preview: boolean;
  first_claim_done: boolean;
  /** The LXP boost running now (LOB-04 pill); the highest one (H-#15). */
  active_lxp_boost: LxpBoostView | null;
  days: DailyCalendarDayView[];
}
