import type { ObservedTrack, ReplayTrack } from '../replay.rules';

/** One car in a replay (SOC-08). */
export interface ReplayCar {
  slot: number;
  player_id: string;
  username: string;
  /** The viewer's own car (the Chase camera starts on it). */
  me: boolean;
  /** No telemetry of its own (bot): drawn from `observed`, or hidden when null. */
  bot: boolean;
  /** Equipped car (CAR-###) at ticket time; null for bots. */
  car_id: string | null;
  /** Final place (server settlement); null when unknown. */
  position: number | null;
  /** Server drift points of the match; null when unknown. */
  drift_pts: number | null;
  /** First tick of `track` (match ticks, 20 Hz). */
  t0: number | null;
  /**
   * One value per tick from `t0`: px/py/pz cm, yaw 0.01° (0–35999), spd
   * 0.1 km/h, slip 0.1°, fl sample flags (32 = inactive: hide the car),
   * vx/vy/vz cm/s, thr/brk 0–100, str −100…100, hb 0/1.
   */
  track: ReplayTrack | null;
  /** Bot slots: other clients' views (px / pz cm, yaw) at the listed ticks. */
  observed: ObservedTrack | null;
}

/**
 * `GET /replays/:matchId` (Replay #1–5). `state: gone` = the match left the
 * last 50 or its telemetry expired (SOC-08c); `cars` is then empty.
 */
export interface ReplayView {
  match_id: string;
  mode: string;
  /** Custom Room match (FRIENDLY). */
  friendly: boolean;
  /** ms epoch; null if never started. */
  started_at: number | null;
  tick_hz: number;
  state: 'ok' | 'gone';
  /** Playback length in ticks (0 when gone). */
  ticks: number;
  cars: ReplayCar[];
}
