/** P1 plan §2.1: body ≤ 64 KB (after gzip decoding). */
export const TELEMETRY_BODY_LIMIT_BYTES = 64 * 1024;

/** P1 plan §2.1: per-user throttle 5 req/s on telemetry. */
export const TELEMETRY_RATE_PER_S = 5;

/** P1 T14: batches kept 30 days; held matches are retained (TTL cleared). */
export const TELEMETRY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * `time_dilation_slack_ticks` (P1 plan §2.5): a batch may end at most this
 * many ticks after the server's elapsed match time × 20.
 */
export const TIME_DILATION_SLACK_TICKS = 40;

/** Reasons recorded on the participant (anti-cheat turns them into verdicts, T15). */
export enum IngestFlag {
  BAD_SIGNATURE = 'bad_signature',
  TIME_DILATION = 'time_dilation',
  TICKS_OUT_OF_RANGE = 'ticks_out_of_range',
  SEQ_CONFLICT = 'seq_conflict',
  CHAIN_BROKEN = 'chain_broken',
  TICK_DISCONTINUITY = 'tick_discontinuity',
}
