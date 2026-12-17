import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { TICK_HZ } from '@/modules/scoring/scoring.types';
import type { ScoringWindow } from '@/modules/scoring/scoring.types';
import type { MatchMode } from './types/match.types';

/** Players per match at start (Drift Duel 1v1; Elimination 5 players, EL-R1). */
export const MODE_SIZE: Readonly<Partial<Record<MatchMode, number>>> = {
  [GameModeCode.DRIFT_DUEL]: 2,
  [GameModeCode.ELIMINATION]: 5,
};

/** Match length; null = open-ended (Drift Club shard visit, Training). */
export const MODE_DURATION_S: Readonly<Record<MatchMode, number | null>> = {
  [GameModeCode.DRIFT_DUEL]: 120,
  [GameModeCode.ELIMINATION]: 300,
  [GameModeCode.DRIFT_CLUB]: null,
  [GameModeCode.TRAINING]: null,
};

/** Elimination windows: the lowest scorer is cut at 2:00, then every 60 s (EL-R1). */
export const ELIMINATION_WINDOWS: readonly ScoringWindow[] = [
  { window: 1, start_tick: 0, end_tick: 120 * TICK_HZ },
  { window: 2, start_tick: 120 * TICK_HZ, end_tick: 180 * TICK_HZ },
  { window: 3, start_tick: 180 * TICK_HZ, end_tick: 240 * TICK_HZ },
  { window: 4, start_tick: 240 * TICK_HZ, end_tick: 300 * TICK_HZ },
];

/** Contract limits sent in the claims. */
export const BATCH_MAX_TICKS = 100;
export const OBSERVE_HZ = 2;

/** Ticket expiry = match end + 10 min (P1 plan §2.1). */
export const TICKET_AFTER_END_MS = 10 * 60_000;
/** BullMQ `match-deadline` fires at the end + 60 s (P1 T13). */
export const DEADLINE_AFTER_END_MS = 60_000;
/** Handoff #5: a disconnected player may return within 90 s. */
export const REJOIN_WINDOW_MS = 90_000;
/**
 * BF49 (QA TC-830), engineering placeholder (not a GDD rule): a Duel rival
 * with no telemetry for this long (two 5 s batches + latency) has dropped,
 * so the other Captain's early `finished` (its client saw the rival leave)
 * is not a quit.
 */
export const RIVAL_SILENT_MS = 12_000;
/**
 * BF70, engineering placeholder (not a GDD rule): at the end of a Duel a
 * rival already silent for RIVAL_SILENT_MS holds the result this much longer
 * instead of the full end + 60 s (the winner waited about 64 s). Their result
 * does not change: the race end decides the penalty (BF33), not this wait.
 */
export const SILENT_RIVAL_END_GRACE_MS = 10_000;

/**
 * Engineering placeholders (not GDD rules):
 * - an open match that nobody starts within 5 min is cancelled;
 * - open-ended tickets (Club shard visit, Training) last at most 2 h.
 */
export const START_WINDOW_MS = 5 * 60_000;
export const OPEN_ENDED_MAX_MS = 2 * 60 * 60_000;

/**
 * An early `finished` is treated as `quit` (RA-R3: leaving before the end).
 * Slack for network latency at the final whistle.
 */
export const FINISH_EARLY_SLACK_MS = 5_000;

/**
 * Anti-cheat thresholds version pinned as `physics_v` (P1 plan §2.5,
 * `anti-cheat/rules/thresholds.ts`).
 */
export const PHYSICS_VERSION = 1;

/** Placeholder AI profile until the bot module (T16) supplies traces. */
export const DEFAULT_AI_PROFILE = 'default';

export const MATCH_DEADLINE_QUEUE = 'match-deadline';
