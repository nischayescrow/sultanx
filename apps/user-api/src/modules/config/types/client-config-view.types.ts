import type { ConfigPayload } from '../keys/registry';
import type { MaintenancePhase } from '../app-status';
import type { PopupTargetKind } from '../keys/popups.schema';

/**
 * Gates for the calling build (P8.2): the version policy evaluated for any
 * build, merged with its legacy `masterClientBuildConfig` row when one exists.
 */
export interface ClientBuildStatus {
  build: number;
  /** build < MSV (or the legacy row says so): APP-03, undismissible (MV-R11). */
  update_required: boolean;
  /** MSV ≤ build < recommended: APP-04 soft nudge, once per session (MV-R12). */
  update_recommended: boolean;
  under_maintenance: boolean;
  upcoming_maintenance: boolean;
  /** Maintenance message in the requested language ('' when none). */
  message: string;
  msv: number | null;
  recommended: number | null;
  latest: number | null;
  /** APP-03 "Update Now" target per platform (P8.2.7). */
  store_urls: { android: string | null; ios: string | null };
}

/** Whole-game maintenance (MV-R1–R5); same for every build. */
export interface ClientMaintenanceView {
  phase: MaintenancePhase;
  kind: 'scheduled' | 'emergency' | null;
  /** Window id; also on the `maintenance:status` socket events. */
  id: string | null;
  /** Scheduled start, or the emergency start. */
  start_at: string | null;
  /** Estimated return time (APP-05). */
  eta: string | null;
  message: string | null;
  /** The warning phase starts this many seconds before `start_at`. */
  warning_s: number;
}

export interface ClientModeView {
  code: string;
  /** available, or (when every room kind is off) hidden / locked. */
  state: 'available' | 'hidden' | 'locked';
  auto: boolean;
  custom: boolean;
  solo: boolean;
  ranked: boolean;
  /** Admin message in the requested language, shown on a locked tile. */
  message: string | null;
  /** 'Will open by' instant (ISO) on a locked tile (LC-R3); null = no timer. */
  opens_at: string | null;
}

/** One season of the `season_calendar` list (B8). */
export interface ClientSeasonView {
  id: number;
  /** First month, `YYYY-MM` (Asia/Riyadh). */
  start: string;
  months: number;
  /** Monthly Battle Passes in the season. */
  passes: number;
  /** [starts_at, ends_at) as UTC instants. */
  starts_at: string;
  ends_at: string;
}

/** One live Lobby surfacing popup (LOB-01i), text in the requested language. */
export interface ClientPopupView {
  id: string;
  target: { kind: PopupTargetKind; ref: string | null };
  title: string;
  body: string;
  cta: string;
  art: string | null;
  /** 1 = highest. */
  priority: number;
  per_session: number;
  cooldown_h: number;
  per_day: number | null;
  per_window: number | null;
  /** Window end (exclusive). */
  ends_at: string;
}

/** `GET /config/client` → `data`. */
export interface ClientConfigView {
  fetch_interval_s: number;
  /** Active version per key, for client logs and support. */
  versions: Record<string, number>;
  /** Null when no build was sent. */
  client: ClientBuildStatus | null;
  /** Countdowns use the HTTP `Date` header as server time (not in the body: ETag). */
  maintenance: ClientMaintenanceView;
  /** Every mode code (Handoff D8) with its Lobby Config state (LC-R3). */
  modes: ClientModeView[];
  club: {
    room_size: number;
    challenge_s: number;
    roam_s: number;
    /** Room length in minutes (Drift Club #59, #69); Mode Select's Drift Club card shows it. */
    room_min: number;
  };
  car_grab: ConfigPayload<'club_car_grab'>;
  /** Royal Treasury Rate now, and the announced change if one is pending. */
  prosperity: {
    index: number;
    next: { index: number; effective_from: string } | null;
  };
  flags: ConfigPayload<'flags'>;
  scoring: ConfigPayload<'scoring'>;
  /** Season list in order; `current_season_id` is 0 before season 1. */
  seasons: { current_season_id: number; list: ClientSeasonView[] };
  economy: ConfigPayload<'economy'>;
  /**
   * Lobby popups live now for this platform and build, in priority order.
   * Not filtered per Captain: `GET /lobby/popups` adds onboarding, Match-15,
   * cooldown and caps (M05).
   */
  popups: { max_per_session: number; items: ClientPopupView[] };
  /** Store switches the client needs before any store call (M17; M24 hides LIV-05 while bundles are off). */
  store: { bundles_enabled: boolean };
  /** PLY-11 Scene Loading: min on screen, 'Still loading…', load failed (seconds; BF35). */
  scene_loading: ConfigPayload<'scene_loading'>;
  /**
   * LOB-01 background key live now (Lobby Config #33–35; BF42): the live
   * schedule's background, else the manual one (default
   * `lobby_bg_desert_plaza`). The client shows it at the next Lobby visit,
   * never mid-match; a key its build does not have shows the default.
   */
  lobby_bg_key: string;
}
