import type { LiveEventTemplate } from '../../config/keys/live-events.schema';
import type {
  CalendarDayState,
  EventPhase,
  EventSetPrice,
} from '../live-events.rules';

/** A catalog item as the event screens show it (art by type + asset id). */
export type LiveEventItemView = {
  code: string;
  name: string;
  rarity: string | null;
  asset_type: string | null;
  asset_id: number | null;
};

export type LiveEventSummary = {
  id: string;
  template: LiveEventTemplate;
  name: string;
  theme: string;
  phase: Exclude<EventPhase, 'ended'>;
  starts_at: string;
  ends_at: string;
  /** Cultural: a login-calendar day can be claimed now (Lobby Events dot). */
  calendar_claimable: boolean;
  /** Event missions: completed / total. */
  missions_done: number;
  missions_total: number;
};

/** LIV-01 Events tab (and the Lobby Events entry). */
export type LiveEventsListView = {
  /** Countdown base (never the device clock). */
  server_now: string;
  events: LiveEventSummary[];
  /** LIV-04: the live LXP Boost weekend, if any (2× LXP only). */
  lxp_boost: {
    live: boolean;
    multiplier: number | null;
    ends_at: string | null;
  };
};

export type LiveEventCalendarView = {
  /** False while an item day is not authored yet: claims stay closed. */
  ready: boolean;
  claimable_day: number | null;
  /** The event's own day now (Day n of 7; 0 or less before the start, > 7 after the calendar). */
  today: number;
  /** Next Riyadh day start (LIV-02c "next reward in"). */
  next_day_at: string;
  days: Array<{
    day: number;
    rc: number;
    item: LiveEventItemView | null;
    state: CalendarDayState;
  }>;
};

export type LiveEventMissionView = {
  id: string;
  task: string;
  mode: string;
  /** Progress units: SR1 in seconds (mm:ss), as the season missions. */
  target: number;
  count: number;
  text: string;
  bpxp: number;
  item: LiveEventItemView | null;
  completed: boolean;
};

export type LiveEventSetView = {
  bundle_id: string;
  items: Array<LiveEventItemView & { owned: boolean; list_rg: number }>;
  price: EventSetPrice;
  bought: boolean;
  /** §34 #1: some items owned (not hidden): shown disabled, not sold until Build_Plan §6 #16. */
  partly_owned: boolean;
  /** LIV-05d: guests link first. */
  account_linked: boolean;
  /** LIV-05e: RG balance for the short-on-RG state (display; the server re-checks). */
  rg_balance: number;
};

export type LiveEventDetailView = LiveEventSummary & {
  server_now: string;
  calendar: LiveEventCalendarView | null;
  missions: LiveEventMissionView[];
  set: LiveEventSetView | null;
};

export type CalendarClaimResult = {
  /** False = nothing claimable (already claimed today, all 7 claimed, closed): a no-op. */
  claimed: boolean;
  day: number | null;
  rc: number;
  item: LiveEventItemView | null;
  event: LiveEventDetailView;
};

/** One event mission a settled match changed (match settle `progress.event_missions`). */
export type EventMissionChange = {
  event_id: string;
  mission_id: string;
  task: string;
  text: string;
  before: number;
  after: number;
  target: number;
  completed: boolean;
  bpxp: number | null;
  item: string | null;
};
