import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankProgressReason } from '../rank-progress/schemas/rank-progress.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { RankProgressionEventType } from './rank-progression.engine';
import {
  newPeakFullRankPromotes,
  toRankProgressAudits,
} from './rank-progression.audit';

describe('rank-progression.audit', () => {
  const changedAt = new Date('2026-08-21T00:00:00.000Z');
  const meta = {
    userId: '507f1f77bcf86cd799439011',
    seasonId: 1,
    rankXpDelta: 50,
    changedAt,
  };

  describe('newPeakFullRankPromotes', () => {
    it('includes first-time full rank-ups vs previous peak', () => {
      const events = [
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE as const,
          fromRank: PlayerRankNo.SALIK,
          toRank: PlayerRankNo.SAQR,
          toSubTier: RankSubTier.I,
        },
      ];
      expect(
        newPeakFullRankPromotes(PlayerRankNo.SALIK, events),
      ).toHaveLength(1);
    });

    it('skips re-promote to a rank already peaked this season', () => {
      const events = [
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE as const,
          fromRank: PlayerRankNo.SAQR,
          toRank: PlayerRankNo.FURSAN,
          toSubTier: RankSubTier.I,
        },
      ];
      expect(
        newPeakFullRankPromotes(PlayerRankNo.FURSAN, events),
      ).toHaveLength(0);
    });

    it('grants skipped ranks in one apply against the starting peak', () => {
      const events = [
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE as const,
          fromRank: PlayerRankNo.SALIK,
          toRank: PlayerRankNo.SAQR,
          toSubTier: RankSubTier.I,
        },
        {
          type: RankProgressionEventType.SUB_TIER_PROMOTE as const,
          rank: PlayerRankNo.SAQR,
          fromSubTier: RankSubTier.I,
          toSubTier: RankSubTier.II,
        },
        {
          type: RankProgressionEventType.SUB_TIER_PROMOTE as const,
          rank: PlayerRankNo.SAQR,
          fromSubTier: RankSubTier.II,
          toSubTier: RankSubTier.III,
        },
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE as const,
          fromRank: PlayerRankNo.SAQR,
          toRank: PlayerRankNo.FURSAN,
          toSubTier: RankSubTier.I,
        },
      ];
      const granted = newPeakFullRankPromotes(PlayerRankNo.SALIK, events);
      expect(granted.map((e) => e.toRank)).toEqual([
        PlayerRankNo.SAQR,
        PlayerRankNo.FURSAN,
      ]);
    });
  });

  describe('toRankProgressAudits', () => {
    it('writes PROMOTE audit with gameDataTrnxId for granted full rank-up', () => {
      const trxnId = '507f1f77bcf86cd799439099';
      const rows = toRankProgressAudits(
        { rank: PlayerRankNo.SALIK, subTier: RankSubTier.NONE },
        [
          {
            type: RankProgressionEventType.FULL_RANK_PROMOTE,
            fromRank: PlayerRankNo.SALIK,
            toRank: PlayerRankNo.SAQR,
            toSubTier: RankSubTier.I,
          },
        ],
        {
          ...meta,
          matchId: '507f1f77bcf86cd799439013',
          gameDataTrnxIdByToRank: new Map([
            [PlayerRankNo.SAQR, trxnId],
          ]),
        },
      );

      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual(
        expect.objectContaining({
          userId: meta.userId,
          prevRank: PlayerRankNo.SALIK,
          currentRank: PlayerRankNo.SAQR,
          prevSubTier: RankSubTier.NONE,
          currentSubTier: RankSubTier.I,
          reason: RankProgressReason.PROMOTE,
          seasonId: 1,
          rankXpDelta: 50,
          matchId: '507f1f77bcf86cd799439013',
          gameDataTrnxId: trxnId,
        }),
      );
    });

    it('writes DEMOTE and SHIELD_ABSORB without gameDataTrnxId', () => {
      const rows = toRankProgressAudits(
        {
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.I,
        },
        [
          {
            type: RankProgressionEventType.SHIELD_ABSORB,
            rank: PlayerRankNo.SAQR,
            subTier: RankSubTier.I,
          },
        ],
        meta,
      );
      expect(rows[0].reason).toBe(RankProgressReason.SHIELD_ABSORB);
      expect(rows[0].gameDataTrnxId).toBeUndefined();
      expect(rows[0].prevRank).toBe(PlayerRankNo.SAQR);
      expect(rows[0].currentRank).toBe(PlayerRankNo.SAQR);

      const demote = toRankProgressAudits(
        { rank: PlayerRankNo.SAQR, subTier: RankSubTier.I },
        [
          {
            type: RankProgressionEventType.FULL_RANK_DEMOTE,
            fromRank: PlayerRankNo.SAQR,
            toRank: PlayerRankNo.SALIK,
            toSubTier: RankSubTier.NONE,
            rankXp: 250,
          },
        ],
        { ...meta, rankXpDelta: -30 },
      );
      expect(demote[0].reason).toBe(RankProgressReason.DEMOTE);
      expect(demote[0].currentRank).toBe(PlayerRankNo.SALIK);
      expect(demote[0].gameDataTrnxId).toBeUndefined();
    });

    it('walks sub-tier then full promote in order', () => {
      const rows = toRankProgressAudits(
        { rank: PlayerRankNo.SAQR, subTier: RankSubTier.II },
        [
          {
            type: RankProgressionEventType.SUB_TIER_PROMOTE,
            rank: PlayerRankNo.SAQR,
            fromSubTier: RankSubTier.II,
            toSubTier: RankSubTier.III,
          },
          {
            type: RankProgressionEventType.FULL_RANK_PROMOTE,
            fromRank: PlayerRankNo.SAQR,
            toRank: PlayerRankNo.FURSAN,
            toSubTier: RankSubTier.I,
          },
        ],
        meta,
      );
      expect(rows[0]).toEqual(
        expect.objectContaining({
          prevRank: PlayerRankNo.SAQR,
          currentRank: PlayerRankNo.SAQR,
          prevSubTier: RankSubTier.II,
          currentSubTier: RankSubTier.III,
          reason: RankProgressReason.PROMOTE,
        }),
      );
      expect(rows[1]).toEqual(
        expect.objectContaining({
          prevRank: PlayerRankNo.SAQR,
          currentRank: PlayerRankNo.FURSAN,
          prevSubTier: RankSubTier.III,
          currentSubTier: RankSubTier.I,
          reason: RankProgressReason.PROMOTE,
        }),
      );
    });
  });
});
