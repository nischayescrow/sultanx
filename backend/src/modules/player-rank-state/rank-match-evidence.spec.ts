import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  DoNotFinishReason,
  RoomType,
} from '../match-player-data/schemas/match-players-data.schema';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
} from '../rank-config/types/rank-xp.types';
import {
  buildRankXpCalcInput,
  duelStreakAfterMatch,
  isRankedSettle,
  toDuelOutcome,
  toExitKind,
} from './rank-match-evidence';

describe('rank-match-evidence', () => {
  it('isRankedSettle is true for DriftDual / Eliminate, false for Training and FreeToPlay', () => {
    expect(isRankedSettle(RankedMode.DRIFT_DUEL)).toBe(true);
    expect(isRankedSettle(RankedMode.ELIMINATION)).toBe(true);
    expect(isRankedSettle('FreeToPlay')).toBe(false);
    expect(isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.TRAINING)).toBe(
      false,
    );
    expect(isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.ONLINE_ROOM)).toBe(
      true,
    );
  });

  it('maps DNF / unfinished to quit and disconnect', () => {
    expect(toExitKind(true, DoNotFinishReason.NONE)).toBe(RankExitKind.NONE);
    expect(toExitKind(false, DoNotFinishReason.NONE)).toBe(RankExitKind.QUIT);
    expect(toExitKind(false, DoNotFinishReason.ABORTED)).toBe(
      RankExitKind.QUIT,
    );
    expect(toExitKind(false, DoNotFinishReason.DISCONNECTED)).toBe(
      RankExitKind.DISCONNECT,
    );
  });

  it('builds Drift Duel input with opponent evidence and quit override path', () => {
    const input = buildRankXpCalcInput(
      RankedMode.DRIFT_DUEL,
      {
        userId: 'a',
        playerRank: PlayerRankNo.SAQR,
        position: 1,
        finished: true,
        driftScore: 4000,
        highestSingleDriftScore: 900,
        topSpeedKmh: 150,
        duelWinStreakBeforeMatch: 2,
      },
      [
        {
          userId: 'a',
          rank: PlayerRankNo.SAQR,
          driftScore: 4000,
          position: 1,
        },
        {
          userId: 'b',
          rank: PlayerRankNo.FURSAN,
          driftScore: 2500,
          position: 2,
        },
      ],
    );

    expect(input).toEqual(
      expect.objectContaining({
        mode: RankedMode.DRIFT_DUEL,
        outcome: RankMatchOutcome.WIN,
        playerRank: PlayerRankNo.SAQR,
        opponentRank: PlayerRankNo.FURSAN,
        opponentDriftScore: 2500,
        duelWinStreakBeforeMatch: 2,
        exitKind: RankExitKind.NONE,
      }),
    );
  });

  it('quit on Drift Duel sets QUIT exit and resets streak after match', () => {
    const input = buildRankXpCalcInput(
      RankedMode.DRIFT_DUEL,
      {
        userId: 'a',
        playerRank: PlayerRankNo.SALIK,
        position: 2,
        finished: false,
        dnfReason: DoNotFinishReason.ABORTED,
        duelWinStreakBeforeMatch: 4,
      },
      [],
    );
    expect(input.exitKind).toBe(RankExitKind.QUIT);
    expect(
      duelStreakAfterMatch(
        toDuelOutcome(2),
        RankExitKind.QUIT,
        4,
      ),
    ).toBe(0);
  });

  it('builds Elimination input with outlast flags and post-Final-3 quit', () => {
    const input = buildRankXpCalcInput(
      RankedMode.ELIMINATION,
      {
        userId: 'me',
        playerRank: PlayerRankNo.AMEER,
        position: 2,
        finished: false,
        dnfReason: DoNotFinishReason.ABORTED,
        reachedFinal3: true,
        driftScore: 3000,
        duelWinStreakBeforeMatch: 0,
      },
      [
        {
          userId: 'me',
          rank: PlayerRankNo.AMEER,
          driftScore: 3000,
          position: 2,
        },
        {
          userId: 'p1',
          rank: PlayerRankNo.SAQR,
          driftScore: 1000,
          position: 4,
        },
        {
          userId: 'p2',
          rank: PlayerRankNo.MALIK,
          driftScore: 5000,
          position: 1,
        },
      ],
    );

    expect(input).toEqual(
      expect.objectContaining({
        mode: RankedMode.ELIMINATION,
        position: 2,
        lobbySize: 3,
        reachedFinal3: true,
        quitAfterFinal3: true,
        exitKind: RankExitKind.QUIT,
      }),
    );
    if (input.mode === RankedMode.ELIMINATION) {
      expect(input.peers.find((p) => p.userId === 'p1')?.outlastedByPlayer).toBe(
        true,
      );
      expect(input.peers.find((p) => p.userId === 'p2')?.outlastedByPlayer).toBe(
        false,
      );
    }
  });
});
