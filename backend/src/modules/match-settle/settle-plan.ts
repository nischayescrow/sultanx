import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import {
  FINISH_EARLY_SLACK_MS,
  REJOIN_WINDOW_MS,
} from '@/modules/match/match.constants';
import { matchTick } from '@/modules/match/match.service';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import { ParticipantExit } from '@/modules/match/types/match.types';
import type { MatchParticipant } from '@/modules/match/schemas/match.schema';
import type { MatchStatsView } from '@/modules/match/types/match.types';
import { TICK_MS } from '@/modules/scoring/scoring.types';
import type { ScoreResult } from '@/modules/scoring/scoring.types';
import { decideElimination, type Placement } from './elimination-cuts';
import {
  duelOutcome,
  type MatchOutcome,
  type SettleExit,
} from './match-exp.calculator';

/** One roster slot's canonical score for settlement. */
export interface SlotScore {
  slot: number;
  /** Null for a bot slot. */
  ticketId: string | null;
  score: ScoreResult;
  /** Anti-cheat VOID: scored as 0 for everyone else (RA #29, G-17). */
  voided: boolean;
}

/** What settlement decides for one human participant, before rewards. */
export interface ParticipantPlan {
  ticketId: string;
  slot: number;
  outcome: MatchOutcome | null;
  position: number | null;
  draw: boolean;
  rewardExit: SettleExit;
  /** Stats over the part of the match the player raced (Elimination: windows played). */
  stats: MatchStatsView;
  /** Elimination: the player's placement (cut, left, survived, draw). */
  placement: Placement | null;
  /** Tick the player stopped racing (cut or left); null = to the end. */
  outTick: number | null;
}

export interface MatchPlan {
  participants: ParticipantPlan[];
  /** Drift points per slot for the standings (voided = 0). */
  points: Map<number, number>;
  positions: Map<number, number | null>;
  placements: Placement[];
  draw: boolean;
}

/**
 * BF33 · Rank #4, Elimination #21, Game Modes #18 (Ashish §57 #3): a
 * disconnected Captain whose match ended while their 90 s rejoin window was
 * still running ([last seen, +90 s)) has no disconnect penalty: they keep
 * the result reached and the match counts as completed (Base pay paid). The
 * −20 RXP applies only once the 90 s ran out before the end. The match end
 * is the scheduled end, or an earlier end when every human left.
 */
export function endedInsideRejoinWindow(
  match: MatchRow,
  p: MatchParticipant,
): boolean {
  if (p.exit !== ParticipantExit.DISCONNECTED) return false;
  const ends = [match.endsAt, match.endedAt]
    .filter((d): d is Date => d instanceof Date)
    .map((d) => d.getTime());
  if (ends.length === 0) return false;
  const lastSeen = Math.max(
    p.lastSeenAt.getTime(),
    match.startedAt?.getTime() ?? 0,
  );
  return Math.min(...ends) < lastSeen + REJOIN_WINDOW_MS;
}

/**
 * The tick a player quit or disconnected at, or null when they raced to the
 * end. A disconnect seen within the last seconds of a timed match counts as
 * finished (the final whistle), and so does one whose match ended inside its
 * 90 s rejoin window (BF33, Rank #4).
 */
export function leaveTickOf(
  match: MatchRow,
  p: MatchParticipant,
): number | null {
  if (p.exit === ParticipantExit.QUIT) {
    return matchTick(match, p.exitAt ?? p.lastSeenAt);
  }
  if (p.exit === ParticipantExit.DISCONNECTED) {
    if (
      match.endsAt &&
      p.lastSeenAt.getTime() >= match.endsAt.getTime() - FINISH_EARLY_SLACK_MS
    ) {
      return null;
    }
    if (endedInsideRejoinWindow(match, p)) return null;
    return matchTick(match, p.lastSeenAt);
  }
  return null;
}

/**
 * Elimination #21 (Ashish §55 #6, BF28): a Captain who quits leaves at the
 * moment of quitting; a disconnect takes the lowest open position when the
 * 90 s rejoin window runs out without a reconnect. Until then the Captain is
 * still in the race, so a cut in those 90 s places them as usual (and the
 * live cuts, which see no exit yet, agree with settlement).
 */
export function eliminationLeaveTickOf(
  match: MatchRow,
  p: MatchParticipant,
): number | null {
  const tick = leaveTickOf(match, p);
  if (tick === null || p.exit !== ParticipantExit.DISCONNECTED) return tick;
  const lastSeen = Math.max(
    p.lastSeenAt.getTime(),
    match.startedAt?.getTime() ?? 0,
  );
  return matchTick(match, new Date(lastSeen + REJOIN_WINDOW_MS));
}

function exitOf(p: MatchParticipant): SettleExit {
  if (p.exit === ParticipantExit.QUIT) return 'quit';
  if (p.exit === ParticipantExit.DISCONNECTED) return 'disconnect';
  return 'completed';
}

/** Stats over ticks before `untilTick` (whole drifts that started before it). */
export function statsUntil(
  score: ScoreResult,
  untilTick: number | null,
  windowsPlayed?: number,
): MatchStatsView {
  if (untilTick === null) return { ...score.stats };
  const drifts = score.drifts.filter((d) => d.start_tick < untilTick);
  const q =
    windowsPlayed !== undefined
      ? score.windows
          .slice(0, windowsPlayed)
          .reduce((t, w) => t + w.points_q, 0)
      : drifts.reduce((t, d) => t + d.points_q, 0);
  const lengthMs = (d: { start_tick: number; end_tick: number }) =>
    (d.end_tick - d.start_tick) * TICK_MS;
  return {
    drift_points: Math.floor(q / 4),
    longest_drift_ms: drifts.reduce((m, d) => Math.max(m, lengthMs(d)), 0),
    peak_drift_speed_dkmh: drifts.reduce((m, d) => Math.max(m, d.peak_dkmh), 0),
    best_single_drift: drifts.reduce(
      (m, d) => Math.max(m, Math.floor(d.points_q / 4)),
      0,
    ),
    drift_count: drifts.length,
    drift_ms: drifts.reduce((t, d) => t + lengthMs(d), 0),
    active_ms: Math.min(score.stats.active_ms, untilTick * TICK_MS),
  };
}

const ZERO_STATS: MatchStatsView = {
  drift_points: 0,
  longest_drift_ms: 0,
  peak_drift_speed_dkmh: 0,
  best_single_drift: 0,
  drift_count: 0,
  drift_ms: 0,
  active_ms: 0,
};

/**
 * Decides outcome, position and exit for every human participant (pure).
 * - Drift Duel: a quitter or disconnecter loses and the other player wins
 *   (Drift Duel R12/R14); else the higher score wins, a draw within 0.5 %
 *   (R3); a voided player scores 0 (RA #29).
 * - Elimination: server cuts per window (R1–R3, R16, R17, R21).
 * - Training, Drift Club: no outcome or position.
 */
export function planMatch(
  match: MatchRow,
  slots: SlotScore[],
  drawToleranceBp: number,
): MatchPlan {
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  const points = new Map<number, number>(
    slots.map((s) => [s.slot, s.voided ? 0 : s.score.stats.drift_points]),
  );
  const positions = new Map<number, number | null>(
    slots.map((s) => [s.slot, null]),
  );
  const humans = match.participants;
  const participants: ParticipantPlan[] = [];
  let placements: Placement[] = [];
  let draw = false;

  const statsFor = (slot: number) => {
    const s = bySlot.get(slot);
    return s && !s.voided ? s.score : null;
  };

  if (match.mode === GameModeCode.DRIFT_DUEL) {
    const leaving = new Map(
      humans.map((p) => [p.slot, leaveTickOf(match, p) !== null]),
    );
    for (const p of humans) {
      const other = slots.find((s) => s.slot !== p.slot);
      const mine = points.get(p.slot) ?? 0;
      const theirs = other ? (points.get(other.slot) ?? 0) : 0;
      const iLeft = leaving.get(p.slot) === true;
      const theyLeft = other ? leaving.get(other.slot) === true : false;
      // BF84 · RA #29: against a voided Captain the other one wins against a
      // score of 0, also when they scored 0 themselves (no 0–0 draw).
      const iVoided = bySlot.get(p.slot)?.voided === true;
      const theyVoided = other?.voided === true;
      const outcome: MatchOutcome = iLeft
        ? 'loss'
        : theyLeft
          ? 'win'
          : theyVoided !== iVoided
            ? theyVoided
              ? 'win'
              : 'loss'
            : duelOutcome(mine, theirs, drawToleranceBp);
      const score = statsFor(p.slot);
      const outTick = iLeft ? leaveTickOf(match, p) : null;
      participants.push({
        ticketId: p.ticketId,
        slot: p.slot,
        outcome,
        position: outcome === 'loss' ? 2 : 1,
        draw: outcome === 'draw',
        rewardExit: iLeft ? exitOf(p) : 'completed',
        stats: score ? statsUntil(score, outTick) : { ...ZERO_STATS },
        placement: null,
        outTick,
      });
      positions.set(p.slot, outcome === 'loss' ? 2 : 1);
    }
    draw = participants.length > 0 && participants.every((p) => p.draw);
    // A bot's standing is the other side of the human's result.
    const human = participants[0];
    for (const s of slots) {
      if (s.ticketId !== null || !human) continue;
      positions.set(s.slot, human.outcome === 'win' ? 2 : 1);
    }
  } else if (match.mode === GameModeCode.ELIMINATION) {
    const leaveBySlot = new Map(
      humans.map((p) => [p.slot, eliminationLeaveTickOf(match, p)]),
    );
    const decided = decideElimination(
      slots.map((s) => ({
        slot: s.slot,
        windowQ: s.voided
          ? match.windows.map(() => 0)
          : match.windows.map(
              (w) =>
                s.score.windows.find((x) => x.window === w.window)?.points_q ??
                0,
            ),
        leaveTick: leaveBySlot.get(s.slot) ?? null,
      })),
      match.windows,
    );
    placements = decided.placements;
    draw = decided.draw;
    for (const pl of placements) positions.set(pl.slot, pl.position);
    for (const p of humans) {
      const pl = placements.find((x) => x.slot === p.slot) ?? null;
      const left = pl?.reason === 'left';
      const outTick = pl?.outTick ?? null;
      // A disconnect placed by a cut inside its 90 s, in a match that ran on
      // past those 90 s, is still a disconnect for Base pay and RXP (Rules
      // #7, #12) unless it came after the Captain was cut. A match that ended
      // inside the 90 s carries no disconnect penalty (BF33, Rank #4):
      // `leaveTickOf` is null then, so the Captain completed it.
      const dcTick =
        p.exit === ParticipantExit.DISCONNECTED ? leaveTickOf(match, p) : null;
      const dcBeforeOut =
        dcTick !== null && (outTick === null || dcTick < outTick);
      const windowsPlayed =
        outTick === null
          ? match.windows.length
          : match.windows.filter((w) => w.start_tick < outTick).length;
      const score = statsFor(p.slot);
      const stats = score
        ? statsUntil(score, outTick, windowsPlayed)
        : { ...ZERO_STATS };
      points.set(p.slot, stats.drift_points);
      participants.push({
        ticketId: p.ticketId,
        slot: p.slot,
        outcome:
          pl === null
            ? null
            : decided.draw
              ? 'draw'
              : pl.position === 1
                ? 'win'
                : 'loss',
        position: pl?.position ?? null,
        draw: decided.draw,
        // Leaving after being eliminated still completes the match (R7, R12).
        rewardExit: left || dcBeforeOut ? exitOf(p) : 'completed',
        stats,
        placement: pl,
        outTick,
      });
    }
    for (const s of slots) {
      if (s.ticketId !== null) continue;
      const pl = placements.find((x) => x.slot === s.slot);
      const windowsPlayed =
        pl?.outTick == null
          ? match.windows.length
          : match.windows.filter((w) => w.start_tick < pl.outTick!).length;
      points.set(
        s.slot,
        statsUntil(s.score, pl?.outTick ?? null, windowsPlayed).drift_points,
      );
    }
  } else {
    for (const p of humans) {
      const score = statsFor(p.slot);
      participants.push({
        ticketId: p.ticketId,
        slot: p.slot,
        outcome: null,
        position: null,
        draw: false,
        rewardExit: 'completed',
        stats: score ? { ...score.stats } : { ...ZERO_STATS },
        placement: null,
        outTick: null,
      });
    }
  }
  return { participants, points, positions, placements, draw };
}
