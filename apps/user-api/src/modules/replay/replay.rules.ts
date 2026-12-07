import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { SampleFlag, TICK_HZ } from '@/modules/scoring/scoring.types';
import type { Observation } from '@/modules/telemetry/telemetry.zod';
import type { Samples } from '@/modules/scoring/scoring.types';

/**
 * Replay & Spectator #1–5 (G08, SOC-08): a replay is the match's stored
 * 20 Hz telemetry (state deltas, not video), read from the batches the
 * match already keeps (no new storage). Pure helpers.
 */

/** Replay #2 / Stats & History #6: only matches still in the last 50. */
export const REPLAY_HISTORY_LIMIT = 50;

/** Replay #2: a replay is kept for 30 days (or until the match leaves the last 50, whichever ends first). */
export const REPLAY_WINDOW_DAYS = 30;
export const REPLAY_WINDOW_MS = REPLAY_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/** Replay #2: the match's replay window has passed (`endedAt`, else `startedAt`; a match with neither is kept). */
export function expired(
  endedAt: Date | null | undefined,
  startedAt: Date | null | undefined,
  now: Date,
): boolean {
  const at = endedAt ?? startedAt;
  return at != null && now.getTime() - at.getTime() > REPLAY_WINDOW_MS;
}

/** Replay #3: modes with a replay at launch (Royal Chase / DHC are post-launch). */
export const REPLAY_MODES: readonly string[] = [
  GameModeCode.DRIFT_DUEL,
  GameModeCode.ELIMINATION,
];

/** Sample channels a replay needs (position cm, yaw 0.01°, speed, slip, flags). */
/**
 * Sample channels a replay needs: position cm, yaw 0.01°, speed, slip,
 * flags, and (G08 fidelity, 2026-11-06) velocity cm/s and the driver's
 * inputs, so the viewer can steer and spin the wheels, light the brakes and
 * lean the body like the race did. All are already stored per batch.
 */
export const REPLAY_CHANNELS = [
  'px',
  'py',
  'pz',
  'yaw',
  'spd',
  'slip',
  'fl',
  'vx',
  'vy',
  'vz',
  'thr',
  'brk',
  'str',
  'hb',
] as const;
export type ReplayChannel = (typeof REPLAY_CHANNELS)[number];
export type ReplayTrack = Record<ReplayChannel, number[]>;

export const REPLAY_ERRORS = {
  REPLAY_NOT_FOUND: 'REPLAY_NOT_FOUND',
  /** Replay #3: Training, held / not-counted, or a mode without replay. */
  REPLAY_NOT_AVAILABLE: 'REPLAY_NOT_AVAILABLE',
} as const;

export type ReplayRefusal = 'mode' | 'held' | 'not_counted' | 'not_ready';

/**
 * Replay #3 (GDD 2026-11-05): why a participant's match has no replay, or
 * null when it has. Held and voided results are the held / not-counted
 * matches. A match the player quit or lost the connection to keeps its
 * replay (up to where they left).
 */
export function refusal(
  mode: string,
  settlement: string | null,
): ReplayRefusal | null {
  if (!REPLAY_MODES.includes(mode)) return 'mode';
  if (settlement === 'held') return 'held';
  if (settlement === 'voided') return 'not_counted';
  if (settlement !== 'settled') return 'not_ready';
  return null;
}

export interface BatchLike {
  tickStart: number;
  tickCount: number;
  samples: Samples;
  observed?: Observation[];
}

/**
 * One car's track from its batches (seq order): ticks `t0 … t0+len-1`, each
 * channel one value per tick. A gap between batches (dropped ticks) holds
 * the last sample and is flagged INACTIVE, like the scorer reads it.
 */
export function buildTrack(
  batches: BatchLike[],
): { t0: number; track: ReplayTrack } | null {
  const sorted = [...batches]
    .filter((b) => b.tickCount > 0)
    .sort((a, b) => a.tickStart - b.tickStart);
  if (sorted.length === 0) return null;
  const t0 = sorted[0].tickStart;
  const last = sorted[sorted.length - 1];
  const len = last.tickStart + last.tickCount - t0;
  const track = Object.fromEntries(
    REPLAY_CHANNELS.map((c) => [c, new Array<number>(len)]),
  ) as ReplayTrack;
  const filled = new Array<boolean>(len).fill(false);
  for (const b of sorted) {
    for (let i = 0; i < b.tickCount; i++) {
      const at = b.tickStart - t0 + i;
      if (at < 0 || at >= len) continue;
      for (const c of REPLAY_CHANNELS) {
        track[c][at] = b.samples[c][i] ?? 0;
      }
      filled[at] = true;
    }
  }
  for (let at = 0; at < len; at++) {
    if (filled[at]) continue;
    for (const c of REPLAY_CHANNELS) {
      track[c][at] = at > 0 ? track[c][at - 1] : 0;
    }
    track.fl[at] = (at > 0 ? track.fl[at - 1] : 0) | SampleFlag.INACTIVE;
  }
  return { t0, track };
}

/** A car without its own telemetry (bot): the 2 Hz+ views other clients sent. */
export interface ObservedTrack {
  tick: number[];
  px: number[];
  pz: number[];
  yaw: number[];
}

/** Every observer's views of `slot`, one per tick (first observer wins), tick order. */
export function observedTrack(
  batches: BatchLike[],
  slot: number,
): ObservedTrack | null {
  const byTick = new Map<number, Observation>();
  for (const b of batches) {
    for (const o of b.observed ?? []) {
      if (o.slot === slot && !byTick.has(o.tick)) byTick.set(o.tick, o);
    }
  }
  if (byTick.size === 0) return null;
  const ticks = [...byTick.keys()].sort((a, b) => a - b);
  return {
    tick: ticks,
    px: ticks.map((t) => byTick.get(t)!.px),
    pz: ticks.map((t) => byTick.get(t)!.pz),
    yaw: ticks.map((t) => byTick.get(t)!.yaw),
  };
}

export const REPLAY_TICK_HZ = TICK_HZ;
