import type { ConfigPayload } from '../keys/registry';

/** Maintenance / update status of the calling build (masterClientBuildConfig). */
export interface ClientBuildStatus {
  build: number;
  update_required: boolean;
  under_maintenance: boolean;
  upcoming_maintenance: boolean;
  message: string;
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
}

/** `GET /config/client` → `data`. */
export interface ClientConfigView {
  fetch_interval_s: number;
  /** Active version per key, for client logs and support. */
  versions: Record<string, number>;
  /** Null when no build was sent or the build has no config row. */
  client: ClientBuildStatus | null;
  /** Every mode code (Handoff D8) with its Lobby Config state (LC-R3). */
  modes: ClientModeView[];
  club: { room_size: number; challenge_s: number; roam_s: number };
  car_grab: ConfigPayload<'club_car_grab'>;
  /** Royal Treasury Rate now, and the announced change if one is pending. */
  prosperity: {
    index: number;
    next: { index: number; effective_from: string } | null;
  };
  flags: ConfigPayload<'flags'>;
  scoring: ConfigPayload<'scoring'>;
}
