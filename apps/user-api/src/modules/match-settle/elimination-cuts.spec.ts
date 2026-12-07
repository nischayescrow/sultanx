import { ELIMINATION_WINDOWS } from '@/modules/match/match.constants';
import { decideElimination, type CutSlot } from './elimination-cuts';

const W = [...ELIMINATION_WINDOWS];
const slot = (
  n: number,
  windowQ: number[],
  leaveTick: number | null = null,
): CutSlot => ({ slot: n, windowQ, leaveTick });
const positions = (r: ReturnType<typeof decideElimination>) =>
  Object.fromEntries(r.placements.map((p) => [p.slot, p.position]));

describe('decideElimination (Elimination R1–R3, R16, R17, R21)', () => {
  it('clean run: cut at 2:00, 3:00, 4:00, 5:00 → positions 5..1', () => {
    const r = decideElimination(
      [
        slot(0, [100, 100, 100, 100]),
        slot(1, [90, 90, 90, 90]),
        slot(2, [80, 80, 80, 0]),
        slot(3, [70, 70, 0, 0]),
        slot(4, [60, 0, 0, 0]),
      ],
      W,
    );
    expect(positions(r)).toEqual({ 0: 1, 1: 2, 2: 3, 3: 4, 4: 5 });
    expect(r.cuts.map((c) => c.cut)).toEqual([[4], [3], [2], [1]]);
    expect(r.cuts[3].match_over).toBe(true);
    expect(r.draw).toBe(false);
  });

  it('each window counts on its own (no coasting on an early lead)', () => {
    const r = decideElimination(
      [
        slot(0, [1_000, 0, 50, 50]),
        slot(1, [10, 50, 50, 50]),
        slot(2, [20, 60, 60, 60]),
        slot(3, [30, 70, 70, 70]),
        slot(4, [5, 0, 0, 0]),
      ],
      W,
    );
    expect(r.cuts[0].cut).toEqual([4]);
    expect(r.cuts[1].cut).toEqual([0]); // led window 1, lowest in window 2
  });

  it('two tied lowest at 2:00 both take 4th; three left race on', () => {
    const r = decideElimination(
      [
        slot(0, [100, 100, 100]),
        slot(1, [90, 90, 0]),
        slot(2, [80, 0]),
        slot(3, [10]),
        slot(4, [10]),
      ],
      W,
    );
    expect(r.cuts[0]).toMatchObject({ cut: [3, 4], position: 4 });
    expect(positions(r)).toEqual({ 0: 1, 1: 2, 2: 3, 3: 4, 4: 4 });
    // 3:00 cuts one (3rd), 4:00 cuts the next (2nd) and ends the match.
    expect(r.cuts).toHaveLength(3);
    expect(r.cuts[2].match_over).toBe(true);
    expect(r.endTick).toBe(W[2].end_tick);
  });

  it('everyone tied at a cut: nobody is cut, the match is a draw, all 1st', () => {
    const r = decideElimination(
      [
        slot(0, [100, 50]),
        slot(1, [90, 50]),
        slot(2, [80, 50]),
        slot(3, [70, 50]),
        slot(4, [60]),
      ],
      W,
    );
    expect(r.draw).toBe(true);
    expect(r.cuts[1]).toMatchObject({ cut: [], draw: true, match_over: true });
    expect(positions(r)).toEqual({ 0: 1, 1: 1, 2: 1, 3: 1, 4: 5 });
  });

  it('a leaver takes the lowest open position at the moment of leaving (R21)', () => {
    const r = decideElimination(
      [
        slot(0, [100, 100, 100, 100]),
        slot(1, [90, 90, 90, 90]),
        slot(2, [80, 80, 80, 80], 1_000), // quits at 0:50
        slot(3, [70, 70, 70, 0]),
        slot(4, [60, 60, 0, 0]),
      ],
      W,
    );
    const left = r.placements.find((p) => p.slot === 2)!;
    expect(left).toMatchObject({
      position: 5,
      reason: 'left',
      aliveAtLeave: 5,
    });
    expect(r.cuts[0].cut).toEqual([4]); // 4th at 2:00
    expect(r.placements.find((p) => p.slot === 4)!.position).toBe(4);
  });

  it('leaving after being eliminated is not a leave (Exit completes the match)', () => {
    const r = decideElimination(
      [
        slot(0, [100, 100, 100, 100]),
        slot(1, [90, 90, 90, 90]),
        slot(2, [80, 80, 80, 0]),
        slot(3, [70, 70, 0, 0]),
        slot(4, [60, 0, 0, 0], W[0].end_tick + 200), // exits after the 2:00 cut
      ],
      W,
    );
    expect(r.placements.find((p) => p.slot === 4)).toMatchObject({
      position: 5,
      reason: 'cut',
    });
  });

  it('quit after the Final 3 records 3 players racing (RA #14: −15)', () => {
    const r = decideElimination(
      [
        slot(0, [100, 100, 100, 100]),
        slot(1, [90, 90, 90, 90], W[2].start_tick + 100), // quits in window 3
        slot(2, [80, 80, 80, 80]),
        slot(3, [70, 70, 0, 0]),
        slot(4, [60, 0, 0, 0]),
      ],
      W,
    );
    expect(r.placements.find((p) => p.slot === 1)).toMatchObject({
      reason: 'left',
      position: 3,
      aliveAtLeave: 3,
    });
  });

  it('the match ends when one player remains', () => {
    const r = decideElimination(
      [
        slot(0, [100]),
        slot(1, [0], 100),
        slot(2, [0], 200),
        slot(3, [0], 300),
        slot(4, [0], 400),
      ],
      W,
    );
    expect(positions(r)).toEqual({ 0: 1, 1: 5, 2: 4, 3: 3, 4: 2 });
    expect(r.cuts).toHaveLength(0);
    expect(r.endTick).toBe(400);
  });

  it('a live cut sees only the windows so far: match_over only when the race is decided', () => {
    const r = decideElimination(
      [
        slot(0, [100]),
        slot(1, [90]),
        slot(2, [80]),
        slot(3, [70]),
        slot(4, [60]),
      ],
      W.slice(0, 1),
      W.length,
    );
    expect(r.cuts).toEqual([
      expect.objectContaining({
        window: 1,
        cut: [4],
        position: 5,
        match_over: false,
      }),
    ]);
    // The four still racing are not placed yet.
    expect(r.placements).toHaveLength(1);
  });
});
