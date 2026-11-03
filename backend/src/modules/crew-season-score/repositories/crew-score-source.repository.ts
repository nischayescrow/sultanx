import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Match, MatchDocument } from '@/modules/match/schemas/match.schema';
import {
  PlayerRankState,
  PlayerRankStateDocument,
} from '@/modules/player-rank-state/schemas/player-rank-state.schema';
import { CrewRankPosition } from '../crew-score';

/**
 * Read-only inputs of the crew score: each member's season ladder position
 * and how many ranked matches they finished this season. Never writes.
 */
@Injectable()
export class CrewScoreSourceRepository {
  constructor(
    @InjectModel(PlayerRankState.name)
    private readonly rankModel: Model<PlayerRankStateDocument>,
    @InjectModel(Match.name)
    private readonly matchModel: Model<MatchDocument>,
  ) {}

  async rankPositions(
    userIds: string[],
    seasonId: number,
  ): Promise<Map<string, CrewRankPosition>> {
    const out = new Map<string, CrewRankPosition>();
    const ids = toObjectIds(userIds);
    if (ids.length === 0) return out;
    const rows = await this.rankModel
      .find({ userId: { $in: ids }, seasonId })
      .select({ userId: 1, rank: 1, subTier: 1, rankXp: 1 })
      .lean();
    for (const row of rows) {
      out.set(String(row.userId), {
        rank: row.rank,
        subTier: row.subTier,
        rankXp: row.rankXp,
      });
    }
    return out;
  }

  /** Ranked matches each player was paid for between `since` and `until`. */
  async rankedMatchCounts(
    userIds: string[],
    since: Date,
    until: Date,
  ): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const ids = toObjectIds(userIds);
    if (ids.length === 0) return out;
    const rows = await this.matchModel.aggregate<{
      _id: Types.ObjectId;
      n: number;
    }>([
      {
        $match: {
          'participants.userId': { $in: ids },
          ranked: true,
          endedAt: { $gte: since, $lt: until },
        },
      },
      { $unwind: '$participants' },
      {
        $match: {
          'participants.userId': { $in: ids },
          'participants.settlement.paid': true,
        },
      },
      { $group: { _id: '$participants.userId', n: { $sum: 1 } } },
    ]);
    for (const row of rows) out.set(String(row._id), row.n);
    return out;
  }
}

function toObjectIds(ids: string[]): Types.ObjectId[] {
  return ids
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
}
