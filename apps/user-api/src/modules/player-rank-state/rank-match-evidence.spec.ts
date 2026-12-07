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
  it('isRankedSettle allows only public online ranked modes', () => {
    expect(isRankedSettle(RankedMode.DRIFT_DUEL)).toBe(true);
    expect(isRankedSettle(RankedMode.ELIMINATION)).toBe(true);
    expect(isRankedSettle('FreeToPlay')).toBe(false);
    expect(isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.TRAINING)).toBe(
      false,
    );
    expect(isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.ONLINE_ROOM)).toBe(
      true,
    );
    expect(isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.CREATED_ROOM)).toBe(
      false,
    );
    expect(isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.JOINED_ROOM)).toBe(
      false,
    );
    expect(
      isRankedSettle(RankedMode.ELIMINATION, RoomType.CREATED_ROOM, false),
    ).toBe(false);
    expect(
      isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.ONLINE_ROOM, true),
    ).toBe(false);
    expect(
      isRankedSettle(RankedMode.DRIFT_DUEL, RoomType.ONLINE_ROOM, false),
    ).toBe(true);
  });

  it('maps DNF reason to quit and disconnect', () => {
    expect(toExitKind(DoNotFinishReason.NONE)).toBe(RankExitKind.NONE);
    expect(toExitKind(undefined)).toBe(RankExitKind.NONE);
    expect(toExitKind(DoNotFinishReason.QUIT)).toBe(RankExitKind.QUIT);
    expect(toExitKind(DoNotFinishReason.DISCONNECTED)).toBe(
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
        dnfReason: DoNotFinishReason.NONE,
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

  it('a draw keeps the Duel win streak; a win adds 1; a loss resets (RA #7, R28)', () => {
    const none = RankExitKind.NONE;
    expect(duelStreakAfterMatch(RankMatchOutcome.DRAW, none, 3)).toBe(3);
    expect(duelStreakAfterMatch(RankMatchOutcome.DRAW, none, 0)).toBe(0);
    expect(duelStreakAfterMatch(RankMatchOutcome.WIN, none, 3)).toBe(4);
    expect(duelStreakAfterMatch(RankMatchOutcome.LOSS, none, 3)).toBe(0);
    // A quit or disconnect resets even when the match would have been a draw.
    expect(
      duelStreakAfterMatch(RankMatchOutcome.DRAW, RankExitKind.QUIT, 3),
    ).toBe(0);
  });

  it('quit on Drift Duel sets QUIT exit and resets streak after match', () => {
    const input = buildRankXpCalcInput(
      RankedMode.DRIFT_DUEL,
      {
        userId: 'a',
        playerRank: PlayerRankNo.SALIK,
        position: 2,
        dnfReason: DoNotFinishReason.QUIT,
        duelWinStreakBeforeMatch: 4,
      },
      [],
    );
    expect(input.exitKind).toBe(RankExitKind.QUIT);
    expect(duelStreakAfterMatch(toDuelOutcome(2), RankExitKind.QUIT, 4)).toBe(
      0,
    );
  });

  it('builds Elimination input with outlast flags and post-Final-3 quit', () => {
    const input = buildRankXpCalcInput(
      RankedMode.ELIMINATION,
      {
        userId: 'me',
        playerRank: PlayerRankNo.AMEER,
        position: 2,
        dnfReason: DoNotFinishReason.QUIT,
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
      expect(
        input.peers.find((p) => p.userId === 'p1')?.outlastedByPlayer,
      ).toBe(true);
      expect(
        input.peers.find((p) => p.userId === 'p2')?.outlastedByPlayer,
      ).toBe(false);
    }
  });
});
