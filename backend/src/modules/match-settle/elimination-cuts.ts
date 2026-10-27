import type { ScoringWindow } from '@/modules/scoring/scoring.types';

/** One Elimination slot (human or bot) as the cut logic sees it. */
export interface CutSlot {
  slot: number;
  /** Quarter-points per window, in `windows` order (missing = 0). */
  windowQ: number[];
  /** Tick the player quit or disconnected at; null when they stayed. */
  leaveTick: number | null;
}

export type PlacementReason = 'cut' | 'left' | 'survived' | 'draw';

export interface Placement {
  slot: number;
  position: number;
  reason: PlacementReason;
  /** Tick the player left the race (cut tick, leave tick); null for the winner(s). */
  outTick: number | null;
  /** Window the player was cut in (1-based); null otherwise. */
  cutWindow: number | null;
  /** Players still racing when this player left; ≤ 3 = after the Final 3 (RA #14). */
  aliveAtLeave: number | null;
}

export interface CutDecision {
  window: number;
  end_tick: number;
  /** Slots cut at this window (tied lowest all go, Elimination R16). */
  cut: number[];
  position: number | null;
  /** Every survivor tied: nobody is cut and the match ends as a draw (R17). */
  draw: boolean;
  match_over: boolean;
}

export interface EliminationOutcome {
  placements: Placement[];
  cuts: CutDecision[];
  draw: boolean;
  /** Tick the race ended (last cut, or the tick the last rival left). */
  endTick: number;
}

/**
 * Server-decided Elimination cuts (Elimination R1–R3, R16, R17, R21; P1
 * T19). Walks the windows in order:
 * - a player who quits or disconnects before a cut takes the lowest open
 *   position at that moment (R21);
 * - at each window end the lowest window score is cut; everyone tied for the
 *   lowest goes and takes the better position they span (R16);
 * - if every survivor ties, nobody is cut and the match ends as a draw with
 *   everyone 1st (R17);
 * - the match ends when one player remains (A-3).
 * Pure: same input → same output.
 */
export function decideElimination(
  slots: CutSlot[],
  windows: ScoringWindow[],
  /** Windows in the whole match (a live cut passes only the windows so far). */
  totalWindows: number = windows.length,
): EliminationOutcome {
  const alive = new Map(slots.map((s) => [s.slot, s]));
  const placements: Placement[] = [];
  const cuts: CutDecision[] = [];
  let nextOpen = slots.length;
  let endTick = windows.length ? windows[windows.length - 1].end_tick : 0;

  const finishWinners = (reason: PlacementReason, tick: number) => {
    for (const s of alive.values()) {
      placements.push({
        slot: s.slot,
        position: 1,
        reason,
        outTick: null,
        cutWindow: null,
        aliveAtLeave: null,
      });
    }
    alive.clear();
    endTick = tick;
  };

  for (let w = 0; w < windows.length && alive.size > 0; w++) {
    const win = windows[w];

    // Leavers before this cut, in the order they left.
    const leavers = [...alive.values()]
      .filter((s) => s.leaveTick !== null && s.leaveTick < win.end_tick)
      .sort((a, b) => a.leaveTick! - b.leaveTick! || a.slot - b.slot);
    for (const s of leavers) {
      if (alive.size <= 1) break;
      placements.push({
        slot: s.slot,
        position: nextOpen,
        reason: 'left',
        outTick: s.leaveTick,
        cutWindow: null,
        aliveAtLeave: alive.size,
      });
      nextOpen -= 1;
      alive.delete(s.slot);
      if (alive.size === 1) {
        finishWinners('survived', s.leaveTick!);
      }
    }
    if (alive.size <= 1) {
      if (alive.size === 1) finishWinners('survived', win.start_tick);
      break;
    }

    const scores = [...alive.values()].map((s) => ({
      slot: s.slot,
      q: s.windowQ[w] ?? 0,
    }));
    const low = Math.min(...scores.map((s) => s.q));
    const lowest = scores.filter((s) => s.q === low).map((s) => s.slot);

    if (lowest.length === alive.size) {
      cuts.push({
        window: win.window,
        end_tick: win.end_tick,
        cut: [],
        position: null,
        draw: true,
        match_over: true,
      });
      finishWinners('draw', win.end_tick);
      return { placements, cuts, draw: true, endTick };
    }

    const position = alive.size - lowest.length + 1;
    for (const slot of lowest.sort((a, b) => a - b)) {
      placements.push({
        slot,
        position,
        reason: 'cut',
        outTick: win.end_tick,
        cutWindow: win.window,
        aliveAtLeave: null,
      });
      alive.delete(slot);
    }
    nextOpen = alive.size;
    const over = alive.size <= 1 || w === totalWindows - 1;
    cuts.push({
      window: win.window,
      end_tick: win.end_tick,
      cut: lowest,
      position,
      draw: false,
      match_over: over,
    });
    if (alive.size === 1) {
      finishWinners('survived', win.end_tick);
    }
  }
  // Still racing after the windows given: a live cut (more windows to come)
  // leaves them unplaced; after the last window (cannot happen with R1–R3,
  // which cut down to one) they are kept 1st.
  if (alive.size > 0 && windows.length >= totalWindows) {
    finishWinners('survived', endTick);
  }

  placements.sort((a, b) => a.position - b.position || a.slot - b.slot);
  return { placements, cuts, draw: false, endTick };
}
