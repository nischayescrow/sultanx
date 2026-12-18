import type { ProfileMatchRow } from '../match-player-data/types/match-player-data.types';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import {
  bestStreak,
  computeModeStats,
  currentStreak,
  toClubSessions,
  toHistoryRow,
} from './profile-stats';

let seq = 0;
const row = (over: Partial<ProfileMatchRow> = {}): ProfileMatchRow => {
  seq += 1;
  return {
    matchId: `m${seq}`,
    roomType: RoomType.ONLINE_ROOM,
    position: 2,
    dnfReason: 0,
    driftScore: 0,
    longestDriftTime: 0,
    topSpeed: 0,
    rankXP: 0,
    coins: 0,
    createdAt: new Date(Date.UTC(2026, 9, 1, 12, 0, seq)),
    updatedAt: new Date(Date.UTC(2026, 9, 1, 12, 0, seq)),
    ...over,
  };
};
const win = (over: Partial<ProfileMatchRow> = {}) =>
  row({ position: 1, ...over });

describe('profile-stats (M09, Stats & History)', () => {
  describe('Drift Duel statistics (board SOC-06a sample)', () => {
    it('52 duels with 25 wins → 48% win rate; no loss count', () => {
      const rows = [
        ...Array.from({ length: 25 }, () => win()),
        ...Array.from({ length: 27 }, () => row()),
      ];
      const s = computeModeStats('duel', 3, rows, rows);
      expect(s).toMatchObject({
        mode: 'duel',
        season: 3,
        matches: 52,
        wins: 25,
        win_rate: 48,
        positions: null,
        top3_rate: null,
      });
      expect(Object.keys(s)).not.toContain('losses');
    });

    it('BF69: a match voided after it was paid counts nowhere; the one voided at settle stays as before', () => {
      const voided = win({ driftScore: 9999, longestDriftTime: 60, voided: true });
      const rows = [voided, win({ driftScore: 5000, longestDriftTime: 20 }), row()];
      const s = computeModeStats('duel', 3, rows, rows);
      expect(s).toMatchObject({
        matches: 2,
        wins: 1,
        win_rate: 50,
        high_score: 5000,
        longest_drift_s: 20,
      });
    });

    it('High Score and Longest Drift are the period best (wins and losses)', () => {
      const rows = [
        row({ driftScore: 8000, longestDriftTime: 52.04 }),
        win({ driftScore: 7600, longestDriftTime: 12.4 }),
      ];
      const s = computeModeStats('duel', null, rows, rows);
      expect(s.high_score).toBe(8000);
      expect(s.longest_drift_s).toBe(52);
      expect(
        computeModeStats('duel', null, [rows[1]], rows).longest_drift_s,
      ).toBe(12.4);
    });

    it('a quit counts as a played, non-won match', () => {
      const rows = [row({ position: 1, dnfReason: 2 }), win()];
      const s = computeModeStats('duel', null, rows, rows);
      expect(s.matches).toBe(2);
      expect(s.wins).toBe(1);
      expect(s.win_rate).toBe(50);
    });

    it('empty period → zeros, no division by zero', () => {
      expect(computeModeStats('duel', 1, [], [])).toMatchObject({
        matches: 0,
        wins: 0,
        win_rate: 0,
        streak_current: 0,
        streak_best: 0,
        high_score: 0,
        longest_drift_s: 0,
      });
    });
  });

  describe('Elimination statistics (board SOC-06b sample)', () => {
    it('positions 6/6/4/4/6 → 26 matches, 23% win rate, top 3 62%', () => {
      const counts = [6, 6, 4, 4, 6];
      const rows = counts.flatMap((n, i) =>
        Array.from({ length: n }, () => row({ position: i + 1 })),
      );
      const s = computeModeStats('elimination', null, rows, rows);
      expect(s.matches).toBe(26);
      expect(s.wins).toBe(6);
      expect(s.win_rate).toBe(23);
      expect(s.top3_rate).toBe(62);
      expect(s.positions).toEqual(
        counts.map((count, i) => ({ position: i + 1, count })),
      );
    });

    it('quits are not placed in the position distribution', () => {
      const rows = [row({ position: 5, dnfReason: 1 }), win()];
      const s = computeModeStats('elimination', null, rows, rows);
      expect(s.positions?.reduce((a, p) => a + p.count, 0)).toBe(1);
    });
  });

  describe('win streaks', () => {
    // newest first: W W L W W W L
    const rows = [win(), win(), row(), win(), win(), win(), row()];

    it('current = wins since the last non-win', () => {
      expect(currentStreak(rows)).toBe(2);
    });

    it('best ever = the longest run over every match', () => {
      expect(bestStreak(rows)).toBe(3);
    });

    it('a quit ends the streak', () => {
      expect(
        currentStreak([win(), row({ position: 1, dnfReason: 2 }), win()]),
      ).toBe(1);
    });

    it('the streak ignores the season filter (live / All-Time)', () => {
      const s = computeModeStats('duel', 2, [], rows);
      expect(s.streak_current).toBe(2);
      expect(s.streak_best).toBe(3);
    });

    describe('BF28 · Player Statistics: a draw keeps the streak; a loss or quit resets it', () => {
      // Settle stores a draw as position 1 with isDraw: true (BF29 flag).
      const draw = () => row({ position: 1, isDraw: true });

      it('W D W (newest first) = 2: the draw neither adds nor ends it', () => {
        expect(currentStreak([win(), draw(), win()])).toBe(2);
      });

      it('a draw on top of a streak keeps it: D W W = 2', () => {
        expect(currentStreak([draw(), win(), win()])).toBe(2);
      });

      it('a loss resets: W L W W = 1; a quit resets: W Q W W = 1', () => {
        expect(currentStreak([win(), row(), win(), win()])).toBe(1);
        expect(
          currentStreak([
            win(),
            row({ position: 1, dnfReason: 2 }),
            win(),
            win(),
          ]),
        ).toBe(1);
      });

      it('best ever: a draw keeps the run (W W D W L W = 3)', () => {
        // newest first: W L W D W W → oldest first W W D W L W
        expect(bestStreak([win(), row(), win(), draw(), win(), win()])).toBe(3);
      });

      it('only draws: streak 0, never counted as wins', () => {
        expect(currentStreak([draw(), draw()])).toBe(0);
        expect(bestStreak([draw(), draw()])).toBe(0);
      });

      it('Drift Duel: a draw is a match, not a win (matches +1, wins +0, Win Rate = Wins ÷ Matches)', () => {
        const base = [win(), row()];
        const before = computeModeStats('duel', null, base, base);
        expect(before).toMatchObject({ matches: 2, wins: 1, win_rate: 50 });
        const withDraw = [draw(), ...base];
        const after = computeModeStats('duel', null, withDraw, withDraw);
        expect(after).toMatchObject({ matches: 3, wins: 1, win_rate: 33 });
        // Newest first D W L: the draw keeps the streak of the win before it.
        expect(after.streak_current).toBe(1);
      });

      it('Elimination: an R17 draw (everyone 1st) stays a 1st-place finish', () => {
        const rows = [draw(), row({ position: 3 })];
        expect(computeModeStats('elimination', null, rows, rows)).toMatchObject(
          {
            matches: 2,
            wins: 1,
          },
        );
      });
    });
  });

  describe('Match History rows (board SOC-07)', () => {
    it('matchmaking win carries points, whole seconds, speed, signed RXP and RC', () => {
      const r = toHistoryRow(
        'elimination',
        win({
          driftScore: 18000,
          longestDriftTime: 45.4,
          topSpeed: 173.2,
          rankXP: 62,
          coins: 22,
        }),
        false,
      );
      expect(r).toMatchObject({
        result: 'win',
        position: 1,
        players: 5,
        last_place: false,
        drift_pts: 18000,
        longest_s: 45,
        peak_speed: 173,
        rxp: 62,
        rc: 22,
        friendly: false,
      });
    });

    it('Elimination 5 / 5 is last place; Duel non-win is LOSS', () => {
      expect(
        toHistoryRow('elimination', row({ position: 5 }), false),
      ).toMatchObject({
        result: 'place',
        position: 5,
        last_place: true,
      });
      expect(toHistoryRow('duel', row({ position: 2 }), false)).toMatchObject({
        result: 'loss',
        players: 2,
        last_place: true,
      });
    });

    describe('BF71 · Result "WIN, LOSS or DRAW" (Drift Duel)', () => {
      // Settle stores a draw as position 1 with isDraw: true for both Captains.
      const draw = (over: Partial<ProfileMatchRow> = {}) =>
        row({ position: 1, isDraw: true, rankXP: 0, coins: 20, ...over });

      it('a Duel draw is marked draw; result stays a value older builds know', () => {
        expect(toHistoryRow('duel', draw(), false)).toMatchObject({
          draw: true,
          result: 'win',
          last_place: false,
          rxp: 0,
          rc: 20,
        });
      });

      it('a friendly Duel draw is marked too', () => {
        expect(toHistoryRow('duel', draw(), true)).toMatchObject({
          draw: true,
          friendly: true,
        });
      });

      it('wins and losses are no draw', () => {
        expect(toHistoryRow('duel', win(), false).draw).toBe(false);
        expect(toHistoryRow('duel', row({ position: 2 }), false).draw).toBe(
          false,
        );
      });

      it('an Elimination draw (R17) stays 1 / 5, shown as WIN', () => {
        expect(toHistoryRow('elimination', draw(), false)).toMatchObject({
          draw: false,
          result: 'win',
          position: 1,
          players: 5,
        });
      });

      it('a Captain who quit a match that ended level is Match Abandoned', () => {
        expect(
          toHistoryRow('duel', draw({ dnfReason: 2, rankXP: -30 }), false),
        ).toMatchObject({ draw: false, result: 'abandoned', rxp: -30 });
      });
    });

    it('a quit is Match Abandoned with the RXP penalty only (rule #9)', () => {
      expect(
        toHistoryRow(
          'elimination',
          row({ dnfReason: 2, rankXP: -30, driftScore: 900, coins: 5 }),
          false,
        ),
      ).toMatchObject({
        result: 'abandoned',
        drift_pts: null,
        longest_s: null,
        peak_speed: null,
        rxp: -30,
        rc: null,
      });
    });

    it('Custom Room rows are FRIENDLY: no RXP, no RC (rule #8)', () => {
      expect(
        toHistoryRow(
          'duel',
          win({ roomType: RoomType.CREATED_ROOM, rankXP: 10, coins: 9 }),
          true,
        ),
      ).toMatchObject({ friendly: true, rxp: null, rc: null, result: 'win' });
    });

    it('started_at is the match start in ISO UTC', () => {
      const at = new Date(Date.UTC(2026, 7, 3, 20, 58));
      expect(
        toHistoryRow('duel', win({ createdAt: at }), false).started_at,
      ).toBe('2026-08-03T20:58:00.000Z');
    });

    it('BF53 · TC-163: an odd stored row still reads (whole numbers, no date → null), never failing the list', () => {
      const odd = win({
        createdAt: undefined as never,
        updatedAt: new Date('invalid'),
        driftScore: 8000.4,
        longestDriftTime: '3.6' as never,
        topSpeed: Number.NaN,
        rankXP: 12.5,
        coins: 33.6,
      });
      expect(toHistoryRow('duel', odd, false)).toMatchObject({
        started_at: null,
        drift_pts: 8000,
        longest_s: 4,
        peak_speed: 0,
        rxp: 13,
        rc: 34,
      });
      const quit = row({ dnfReason: 2, rankXP: -30, createdAt: 'x' as never });
      expect(toHistoryRow('duel', quit, false)).toMatchObject({
        result: 'abandoned',
        rxp: -30,
      });
    });

    describe('BF84 · a match voided after it was paid (Statistics & History #13)', () => {
      // BF69 markVoided: the row stays, with nothing earned and voided: true.
      const voidedRow = (over: Partial<ProfileMatchRow> = {}) =>
        row({ position: 1, voided: true, ...over });

      it("the voided Captain's own row is marked; no points or rewards; result stays for older builds", () => {
        expect(toHistoryRow('duel', voidedRow(), false)).toMatchObject({
          voided: true,
          result: 'win',
          drift_pts: 0,
          longest_s: 0,
          peak_speed: 0,
          rxp: 0,
          rc: 0,
        });
        expect(
          toHistoryRow('elimination', voidedRow({ position: 3 }), false),
        ).toMatchObject({ voided: true, result: 'place' });
      });

      it('a voided quit is marked too', () => {
        expect(
          toHistoryRow('duel', voidedRow({ dnfReason: 2 }), false),
        ).toMatchObject({ voided: true, result: 'abandoned', rxp: 0 });
      });

      it("the other Captain's corrected row is a plain WIN (Rank Algorithm #29, BF73)", () => {
        // BF73 markCorrectedWin: position 1, isDraw false, the paid amounts.
        const corrected = win({ isDraw: false, rankXP: 41, coins: 18 });
        expect(toHistoryRow('duel', corrected, false)).toMatchObject({
          voided: false,
          result: 'win',
          draw: false,
          rxp: 41,
          rc: 18,
        });
      });

      it('a row with no flag (every row before BF69) is not voided', () => {
        expect(toHistoryRow('duel', row(), false).voided).toBe(false);
      });

      it('a Drift Club session with a voided match is marked', () => {
        const [s, other] = toClubSessions(
          [
            row({ matchId: 'club1', voided: true }),
            row({ matchId: 'club1', voided: true }),
            row({ matchId: 'club0' }),
          ],
          false,
        );
        expect(s).toMatchObject({ match_id: 'club1', voided: true });
        expect(other).toMatchObject({ match_id: 'club0', voided: false });
      });
    });
  });

  describe('Drift Club session summaries (board SOC-07c)', () => {
    it('rows of one club match form one session; points and RC add up', () => {
      const t0 = Date.UTC(2026, 7, 3, 23, 0);
      const a = row({
        matchId: 'club1',
        driftScore: 20000,
        longestDriftTime: 31,
        topSpeed: 170,
        coins: 10,
        createdAt: new Date(t0 + 12 * 60000),
        updatedAt: new Date(t0 + 24 * 60000),
      });
      const b = row({
        matchId: 'club1',
        driftScore: 28200,
        longestDriftTime: 22,
        topSpeed: 176,
        coins: 8,
        createdAt: new Date(t0),
        updatedAt: new Date(t0 + 10 * 60000),
      });
      const c = row({
        matchId: 'club0',
        driftScore: 100,
        createdAt: new Date(t0 - 3600000),
        updatedAt: new Date(t0 - 3000000),
      });
      const [s, older] = toClubSessions([a, b, c], false);
      expect(s).toMatchObject({
        match_id: 'club1',
        result: 'session',
        drift_pts: 48200,
        longest_s: 31,
        peak_speed: 176,
        rxp: null,
        rc: 18,
        session_min: 24,
      });
      expect(s.started_at).toBe(new Date(t0).toISOString());
      expect(older.match_id).toBe('club0');
    });

    it('keeps at most 50 sessions', () => {
      const rows = Array.from({ length: 60 }, (_, i) =>
        row({ matchId: `c${i}` }),
      );
      expect(toClubSessions(rows, false)).toHaveLength(50);
    });
  });
});
