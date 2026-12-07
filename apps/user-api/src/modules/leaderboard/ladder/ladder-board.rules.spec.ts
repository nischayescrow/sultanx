import { seasonLadderRxp } from '@/modules/crew-season-score/crew-score';
import { DEFAULT_RANK_LADDER } from '@/modules/rank-config/defaults/default-rank-config';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  compareStat,
  firstMatch,
  LADDER_MIN_MATCHES,
  matchesSearch,
  rankThresholds,
  showsRxp,
  sortLadder,
  statValues,
  topPercent,
  windowAround,
} from './ladder-board.rules';

describe('M14 ladder board rules (GDD Leaderboards)', () => {
  it('R2: ladder entries Saqr I 200 · Fursan I 1,700 · Ameer I 3,950 · Malik I 6,950 · Sultan X 12,950', () => {
    const at = (rank: PlayerRankNo, subTier = 1, rankXp = 0) =>
      seasonLadderRxp({ rank, subTier, rankXp }, DEFAULT_RANK_LADDER);
    expect(at(PlayerRankNo.SALIK)).toBe(0);
    expect(at(PlayerRankNo.SAQR)).toBe(200);
    expect(at(PlayerRankNo.FURSAN)).toBe(1700);
    expect(at(PlayerRankNo.AMEER)).toBe(3950);
    expect(at(PlayerRankNo.MALIK)).toBe(6950);
    expect(at(PlayerRankNo.SULTAN_X)).toBe(12950);
    // Uncapped above Sultan X; sub-tier steps inside a rank.
    expect(at(PlayerRankNo.SULTAN_X, 1, 626)).toBe(13576);
    expect(at(PlayerRankNo.SAQR, 3, 76)).toBe(200 + 2 * 500 + 76);
  });

  it('R2: RXP descending, earlier time reaching the total wins a tie', () => {
    const rows = sortLadder([
      { userId: 'a', rxp: 1824, reachedAt: 300 },
      { userId: 'b', rxp: 2448, reachedAt: 500 },
      { userId: 'c', rxp: 1824, reachedAt: 100 },
      { userId: 'd', rxp: 1824, reachedAt: 100 },
    ]);
    expect(rows.map((r) => r.userId)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('R3: 5 ranked matches to show on Seasonal', () => {
    expect(LADDER_MIN_MATCHES).toBe(5);
  });

  it('R6: Top X% = ceil(position ÷ qualified × 100), min 1%, hidden below 1,000', () => {
    expect(topPercent(12406, 48000)).toBe(26);
    expect(topPercent(1, 50000)).toBe(1);
    expect(topPercent(3, 1000)).toBe(1);
    expect(topPercent(500, 1000)).toBe(50);
    expect(topPercent(10, 999)).toBeNull();
    expect(topPercent(null, 5000)).toBeNull();
  });

  it('R4: 25 above and below the own row, clipped to the board', () => {
    expect(windowAround(12406, 48000)).toEqual({ start: 12380, end: 12431 });
    expect(windowAround(3, 10)).toEqual({ start: 0, end: 10 });
    expect(windowAround(null, 10)).toBeNull();
    expect(windowAround(11, 10)).toBeNull();
  });

  it('R15/R17: stat values with the time first reached; earlier wins ties', () => {
    const v = statValues([
      { createdAt: 1, driftScore: 900, longestDriftTime: 4.26, win: true },
      { createdAt: 2, driftScore: 1200, longestDriftTime: 3, win: true },
      { createdAt: 3, driftScore: 1200, longestDriftTime: 6.04, win: false },
      { createdAt: 4, driftScore: 100, longestDriftTime: 1, win: true },
    ]);
    expect(v).toEqual({
      high_score: 1200,
      high_score_at: 2,
      longest_drift: 6,
      longest_drift_at: 3,
      win_streak: 2,
      win_streak_at: 2,
    });
    const sorted = [
      { userId: 'x', value: 10, at: 9 },
      { userId: 'y', value: 10, at: 2 },
      { userId: 'z', value: 12, at: 50 },
    ].sort(compareStat);
    expect(sorted.map((s) => s.userId)).toEqual(['z', 'y', 'x']);
  });

  it('BF29 win streak: a draw keeps the run, a loss or a quit resets it (Achievements R7, Statistics)', () => {
    const row = (createdAt: number, win: boolean, draw = false) => ({
      createdAt,
      driftScore: 0,
      longestDriftTime: 0,
      win,
      draw,
    });
    // W W D W → 3 (the draw neither adds nor resets)
    expect(
      statValues([row(1, true), row(2, true), row(3, false, true), row(4, true)])
        .win_streak,
    ).toBe(3);
    // W W L W → 2 (a loss resets; a quit reaches here as a non-win row)
    const v = statValues([
      row(1, true),
      row(2, true),
      row(3, false),
      row(4, true),
    ]);
    expect([v.win_streak, v.win_streak_at]).toEqual([2, 2]);
    // D D → 0 (draws alone never start a run)
    expect(
      statValues([row(1, false, true), row(2, false, true)]).win_streak,
    ).toBe(0);
  });

  it('R8: search by name (any case) or exact Player ID', () => {
    expect(matchesSearch('layla', 'Layla Nasser', '1234567890')).toBe(true);
    expect(matchesSearch('1234567890', 'Layla Nasser', '1234567890')).toBe(
      true,
    );
    expect(matchesSearch('Qadir_77', 'Layla Nasser', '1234567890')).toBe(false);
    expect(matchesSearch('  ', 'Layla', '1')).toBe(false);
  });

  it('R8: search finds the best placed match anywhere on the board, a chunk at a time', async () => {
    const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((userId) => ({
      userId,
    }));
    const asked: string[][] = [];
    const matching = new Set(['f', 'd']);
    const find = (ids: string[]) => {
      asked.push(ids);
      return Promise.resolve(ids.filter((id) => matching.has(id)));
    };
    expect(await firstMatch(order, find, 3)).toBe(3); // d (4th) before f
    expect(asked).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]); // stops at the first chunk with a match
    expect(await firstMatch(order, () => Promise.resolve([]), 3)).toBe(-1);
    expect(await firstMatch([], find)).toBe(-1);
  });

  it('Leaderboards #35: only the own row shows RXP; no switch', () => {
    expect(showsRxp('me', 'me')).toBe(true);
    expect(showsRxp('other', 'me')).toBe(false);
  });

  it('ADM-50: rank thresholds from the default ladder match R2 (A2)', () => {
    expect(rankThresholds(DEFAULT_RANK_LADDER)).toEqual([
      { rank: PlayerRankNo.SAQR, rxp: 200 },
      { rank: PlayerRankNo.FURSAN, rxp: 1700 },
      { rank: PlayerRankNo.AMEER, rxp: 3950 },
      { rank: PlayerRankNo.MALIK, rxp: 6950 },
      { rank: PlayerRankNo.SULTAN_X, rxp: 12950 },
    ]);
    // Order of the stored ladder does not matter.
    expect(rankThresholds([...DEFAULT_RANK_LADDER].reverse())).toEqual(
      rankThresholds(DEFAULT_RANK_LADDER),
    );
  });
});
