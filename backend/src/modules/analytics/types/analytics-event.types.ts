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
    reward_type: 'rc' | 'cosmetic' | 'lxp_boost' | 'rental';
    /** RC granted (after the Prosperity Index); 0 on non-RC days. */
    rc: number;
  };
}

/**
 * Analytics › Alerts "RC faucet spike" (B5): a player's RC earned in one
 * Riyadh day passed `economy.rc_daily_alert`. Sent once per player per day,
 * by the grant that crosses the threshold.
 */
export interface RcDailyAlertEvent {
  name: 'rc_daily_alert';
  userId: string;
  params: {
    /** Riyadh day, `YYYY-MM-DD`. */
    day_key: string;
    /** RC earned that day, after the Prosperity Index. */
    rc_today: number;
    threshold: number;
    /** Ledger source of the grant that crossed the threshold. */
    source: string;
  };
}

/** EV-023 `achievement_unlock`: achievement tier + Title grant (MF5). */
export interface AchievementUnlockEvent {
  name: 'achievement_unlock';
  userId: string;
  params: {
    ach_id: string;
    /** 1 = Bronze … 5 = Royal. */
    tier: number;
    title_id: string;
  };
}

/** EV-010 `mission_event`: mission assigned/completed (MF5 sends `completed`). */
export interface MissionEvent {
  name: 'mission_event';
  userId: string;
  params: {
    action: 'assigned' | 'completed';
    mission_id: string;
    /**
     * `event` = a Live Events mission (M24). The GDD enum lists daily/weekly
     * only; the event value is an open item for Ashish (X.4.9).
     */
    cadence: 'daily' | 'weekly' | 'event';
    /** null for event missions (they have no difficulty tier). */
    difficulty: 'e' | 'm' | 'h' | null;
    /** RC granted (after the Prosperity Index). */
    rc: number;
  };
}

/** EV-022 `level_up`: Player Level reached (M08), once per player and level. */
export interface LevelUpEvent {
  name: 'level_up';
  userId: string;
  params: {
    level: number;
    lxp_total: number;
  };
}

/**
 * EV-002 `match_end` with the server's settled values (G01). The client
 * still sends its own copy with the device-only params (mmr_gap,
 * fps_bucket, desync_flag), which the server does not know.
 */
export interface MatchEndEvent {
  name: 'match_end';
  userId: string;
  params: {
    mode: string;
    room_type: 'matchmaking' | 'custom' | 'solo';
    /** win / loss / draw (Duel), pos_1…pos_5 (Elimination), quit / dc, or done (Training, Drift Club). */
    result: string;
    position: number;
    drift_pts: number;
    longest_drift_s: number;
    peak_speed_kmh: number;
    rank_xp_delta: number;
    rc_earned: number;
    duration_s: number;
    streak: number;
    first_of_day: boolean;
  };
}

/**
 * EV-020 `club_activity` (Analytics: Drift Club session and micro-challenge
 * telemetry): the server side, `challenge_win` with the RC it paid (G04).
 * The client sends join / leave / challenge_start.
 */
export interface ClubActivityEvent {
  name: 'club_activity';
  userId: string;
  params: {
    action: 'challenge_win';
    challenge_id: string;
    /** Place in the challenge (1–3). */
    position: number;
    rc: number;
    room_type: 'matchmaking' | 'custom';
  };
}

/**
 * EV-009 `bp_event` (M23): tier up, Premium unlock, catch-up buy, grace-week
 * buy, pass complete, and (BF29) `auto_claim` when the grace week's end
 * grants a Captain's unclaimed rewards. `pack` names the catch-up pack
 * (`pack5_275`).
 */
export interface BpEvent {
  name: 'bp_event';
  userId: string;
  params: {
    action:
      | 'tier_up'
      | 'premium_buy'
      | 'catchup_buy'
      | 'grace_buy'
      | 'complete'
      | 'auto_claim';
    pass_id: string;
    tier: number;
    rg_spent: number;
    pack: string;
  };
}

/**
 * M17 store events (Analytics GDD Events sheet; Rules #3: economy and
 * purchase events are emitted by the server only).
 * EV-005 `currency_spend`: any RC or RG debit.
 */
export interface CurrencySpendEvent {
  name: 'currency_spend';
  userId: string;
  params: {
    currency: 'RC' | 'RG';
    /** car / accessory / earned_edition / bp_premium / bp_catchup / rental / other … */
    sink: string;
    item_id: string;
    rarity: string;
    amount: number;
    balance_after: number;
    /** Discount Engine OI 2: deal fields on spend events ('' when none). */
    deal_id: string;
    instrument: string;
    discount_pct: number;
  };
}

/** EV-017 `car_acquired`: a car instance enters the Garage (store buy). */
export interface CarAcquiredEvent {
  name: 'car_acquired';
  userId: string;
  params: {
    car_model: string;
    car_theme: string;
    rarity: string;
    source: 'buy' | 'bp' | 'member_car' | 'earned_edition' | 'reward';
    kit_items: number;
    rc_price: number;
    rg_price: number;
  };
}

/** EV-028 `drop_event`: Thursday 8 PM GST drop lifecycle. */
export interface DropEvent {
  name: 'drop_event';
  userId: string;
  params: {
    action: 'golive' | 'view' | 'first_sale';
    drop_id: string;
    items: number;
  };
}

/** EV-013 `item_view`: item detail opened. */
export interface ItemViewEvent {
  name: 'item_view';
  userId: string;
  params: {
    item_id: string;
    category: string;
    rarity: string;
    price: number;
    currency: string;
    surface: string;
    pedestal: boolean;
  };
}

/** EV-014 `wishlist_add`: wishlist add / remove. */
export interface WishlistEvent {
  name: 'wishlist_add';
  userId: string;
  params: {
    item_id: string;
    action: 'add' | 'remove';
    price: number;
    eta_days: number;
  };
}

/** EV-015 `test_drive`: a Test Drive starts / ends (G07; per drive). */
export interface TestDriveEvent {
  name: 'test_drive';
  userId: string;
  params: {
    action: 'start' | 'end';
    car_model: string;
    car_theme: string;
    /** Driven seconds of this drive (0 at start). */
    duration_s: number;
    /** The car's whole budget is used. */
    completed: boolean;
  };
}

/** EV-016 `rental_event`: grant / start / expire / convert / nudge_3rd (G07); `kind` daily (Day 5) / paid. */
export interface RentalEvent {
  name: 'rental_event';
  userId: string;
  params: {
    action: 'grant' | 'start' | 'expire' | 'convert' | 'nudge_3rd';
    car_model: string;
    days: number;
    rg: number;
    rental_n: number;
    /** `daily` (Day 5) or `paid` (the GA4 spec sends anything else as `other`). */
    kind: string;
  };
}

/** EV-030 `redrop_vote`: Archive re-drop vote cast (vote counts never shown to players). */
export interface RedropVoteEvent {
  name: 'redrop_vote';
  userId: string;
  params: { item_id: string; votes_total: number };
}

/**
 * EV-031 `reminder_set`: Remind me set or cleared on Drop Day or a Crown
 * auction (sent only when the state changes). Opening the reminder push is the
 * existing `notif_opened` with NT-035 / NT-036.
 */
export interface ReminderSetEvent {
  name: 'reminder_set';
  userId: string;
  params: {
    target: 'dropday' | 'auction';
    target_id: string;
    action: 'set' | 'clear';
  };
}

/**
 * PLACEHOLDER (M24): the Analytics GDD has no Live Events event yet
 * (participation is open item X.4.9, Ashish). Name and params may change once
 * the GDD adds one; keep consumers loose until then.
 */
export interface LiveEventEvent {
  name: 'live_event';
  userId: string;
  params: {
    action: 'calendar_claim' | 'mission_complete' | 'set_buy';
    event_id: string;
    template: string;
    [extra: string]: string | number;
  };
}

/** EV-006 `iap_purchase` (M18): a store-validated real-money purchase. */
export interface IapPurchaseEvent {
  name: 'iap_purchase';
  userId: string;
  params: {
    /** Play product id, e.g. rg_1999. */
    sku: string;
    /**
     * rg_pack / falcon_vault / royal_vault / vip (Server & Backend #13: `vip`,
     * the Analytics sheet still says `sultans_circle`; the GA4 mapper maps it).
     */
    pillar: IapPillar;
    usd: number;
    rg_granted: number;
    is_first: boolean;
    store: 'google_play';
  };
}

export type IapPillar = 'rg_pack' | 'falcon_vault' | 'royal_vault' | 'vip';

/** EV-007 `subscription_state` states (Analytics Events sheet). */
export type SubscriptionStateKind =
  'start' | 'renew' | 'cancel' | 'lapse' | 'resub';

/**
 * EV-007 `subscription_state` (M19 / BF15): start / renew / cancel / lapse /
 * resub per SKU. Store grace is not a lapse (AC-10 pitfall).
 */
export interface SubscriptionStateEvent {
  name: 'subscription_state';
  userId: string;
  params: {
    /** Subscription pillar, e.g. royal_vault (GDD example `sku=royal_vault`). */
    sku: string;
    state: SubscriptionStateKind;
    /** Billing cycle number of this subscription (1 = first term). */
    cycle_n: number;
    /** The Captain holds both vaults (Falcon + Royal) after this change. */
    co_hold: boolean;
  };
}

/** EV-008 `vault_claim` (M19 / BF15): the daily in-app RG claim (Falcon 75, Royal 50). */
export interface VaultClaimEvent {
  name: 'vault_claim';
  userId: string;
  params: {
    /** falcon_vault / royal_vault. */
    sku: string;
    /** RG granted by this claim. */
    rg: number;
    /** Consecutive days claimed, this claim included. */
    streak_days: number;
    /** The claim was banked (kept for later) rather than taken that day. */
    banked: boolean;
  };
}

/** EV-004 `currency_earn`: any RC or RG credit (M18 sends RG from packs). */
export interface CurrencyEarnEvent {
  name: 'currency_earn';
  userId: string;
  params: {
    currency: 'rc' | 'rg';
    /** race_income / contracts / … / vault_instant / vault_claim / pack / refund / other. */
    source: string;
    amount: number;
    balance_after: number;
    mode: string;
    ref_id: string;
    /** Which vault (falcon_vault / royal_vault) for vault_instant / vault_claim (Maulik §64.1). */
    sku?: string;
  };
}

/**
 * EV-039 `experiment_exposure` (AB Testing › Architecture): once per Captain
 * per experiment, when the variant first changes what the Captain gets; never
 * at assignment, never after a config-fetch failure.
 */
export interface ExperimentExposureEvent {
  name: 'experiment_exposure';
  userId: string;
  params: {
    /** EX-### */
    exp_id: string;
    /** Variant key, e.g. `B`. */
    variant: string;
    /** This experiment's exposure count for the Captain (always 1: once). */
    exposure_n: number;
  };
}

/** Crew changes the server sends for EV-025 `social_event` (Ashish 2026-12-03 Crew #6). */
export const CREW_SOCIAL_ACTIONS = [
  'crew_create',
  'crew_join',
  'crew_leave',
  'crew_kick',
  'crew_disband',
] as const;
export type CrewSocialAction = (typeof CREW_SOCIAL_ACTIONS)[number];

/**
 * EV-025 crew event `source` (Ashish FINAL 2026-12-08): the Captain's own
 * action, a staff change in the admin panel, or the account deletion run.
 * Crew adoption (AC-19) counts `player` only.
 */
export const CREW_EVENT_SOURCES = [
  'player',
  'admin',
  'account_deletion',
] as const;
export type CrewEventSource = (typeof CREW_EVENT_SOURCES)[number];

/**
 * EV-025 `social_event` (action, target, crew_id, source), crew actions only:
 * the server is the source of truth and sends them when the change happens,
 * also for a Captain who is offline (kicked, or a join accepted while away),
 * for admin-panel changes and when an account deletion runs. `userId` is the
 * Captain the change happened to (the kicked one for `crew_kick`).
 */
export interface SocialEvent {
  name: 'social_event';
  userId: string;
  params: {
    action: CrewSocialAction;
    crew_id: string;
    source: CrewEventSource;
  };
}

export type ServerAnalyticsEvent =
  | SocialEvent
  | IapPurchaseEvent
  | SubscriptionStateEvent
  | VaultClaimEvent
  | ExperimentExposureEvent
  | CurrencyEarnEvent
  | BpEvent
  | ClubActivityEvent
  | DailyBonusClaimEvent
  | RcDailyAlertEvent
  | AchievementUnlockEvent
  | MissionEvent
  | LevelUpEvent
  | MatchEndEvent
  | CurrencySpendEvent
  | CarAcquiredEvent
  | DropEvent
  | ItemViewEvent
  | WishlistEvent
  | RentalEvent
  | TestDriveEvent
  | RedropVoteEvent
  | ReminderSetEvent
  | LiveEventEvent;

export type ServerAnalyticsSink = (
  event: ServerAnalyticsEvent & { at: string },
) => void | Promise<void>;
