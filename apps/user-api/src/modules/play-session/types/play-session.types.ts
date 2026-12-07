/** Why the client asks for a session (Handoff #3). */
export enum PlaySessionOpenReason {
  /** App process started: always a new session. */
  COLD_START = 'cold_start',
  /** Back from background: same session unless idle ≥ 30 min. */
  RESUME = 'resume',
}

export enum PlaySessionCloseReason {
  COLD_START = 'cold_start',
  IDLE = 'idle',
}

/** Handoff #3: a session ends after 30 minutes without activity. */
export const PLAY_SESSION_IDLE_MS = 30 * 60 * 1000;

/** `POST /play-sessions` → `data`. Times are server epoch ms. */
export interface PlaySessionView {
  play_session_id: string;
  /** True when the existing session continues (resume within 30 min). */
  resumed: boolean;
  started_at: number;
  server_time: number;
  idle_timeout_s: number;
}
