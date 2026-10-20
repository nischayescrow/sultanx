/**
 * Server-side analytics events (Analytics GDD Events sheet). Names and
 * params follow the GDD; enums stay latin snake_case in every locale.
 */

/** EV-011 `daily_bonus_claim`: day_index:int, reward_type:str, rc:int. */
export interface DailyBonusClaimEvent {
  name: 'daily_bonus_claim';
  userId: string;
  params: {
    /** Weekday of the calendar, Monday = 1 … Sunday = 7. */
    day_index: number;
    /**
     * `rc` or `cosmetic` per the GDD. Day 2 grants only an LXP boost, which
     * the GDD enum does not cover; it is sent as `lxp_boost` (open item).
     */
    reward_type: 'rc' | 'cosmetic' | 'lxp_boost';
    /** RC granted (after the Prosperity Index); 0 on non-RC days. */
    rc: number;
  };
}

export type ServerAnalyticsEvent = DailyBonusClaimEvent;

export type ServerAnalyticsSink = (
  event: ServerAnalyticsEvent & { at: string },
) => void | Promise<void>;
