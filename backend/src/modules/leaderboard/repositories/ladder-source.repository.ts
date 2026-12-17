import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Match, MatchDocument } from '@/modules/match/schemas/match.schema';
import {
  PlayerRankState,
  PlayerRankStateDocument,
} from '@/modules/player-rank-state/schemas/player-rank-state.schema';
import {
  DoNotFinishReason,
  MatchPlayerData,
  MatchPlayerDataDocument,
  RoomType,
} from '@/modules/match-player-data/schemas/match-players-data.schema';
import {
  isStaffRole,
  UserAccStatus,
  UserRole,
} from '@/modules/user/schemas/user.schema';
import type { CrewRankPosition } from '@/modules/crew-season-score/crew-score';
import {
  frameOrStarter,
  photoOrStarter,
} from '@/modules/catalog/starter-identity';

export type LadderPosition = CrewRankPosition & {
  userId: string;
  /** Last ranked match (R2 tie-break stand-in, see M14 open item Maulik-1). */
  reachedAt: number;
};

export type LadderCard = {
  userId: string;
  playerId: string;
  name: string;
  deleted: boolean;
  photoId: number;
  photoFrameId: number;
  nameFrameId: number;
  titleId: number | null;
  crewTag: string | null;
  /** The crew's emblem, shown beside the tag (Ashish 2026-12-03 Crew #7). */
  crewEmblemId: number | null;
  liveStatus: number;
};

export type StatSourceRow = {
  userId: string;
  createdAt: number;
  driftScore: number;
  longestDriftTime: number;
  win: boolean;
  /** BF29: a finished draw (keeps the win run). */
  draw: boolean;
};

/**
 * Read-only inputs of the M14 boards: season ladder positions, ranked match
 * counts, ranked match rows per mode, and the row cards. Never writes.
 */
@Injectable()
export class LadderSourceRepository {
  constructor(
    @InjectModel(PlayerRankState.name)
    private readonly rankModel: Model<PlayerRankStateDocument>,
    @InjectModel(Match.name)
    private readonly matchModel: Model<MatchDocument>,
    @InjectModel(MatchPlayerData.name)
    private readonly mpdModel: Model<MatchPlayerDataDocument>,
  ) {}

  /** Every season ladder position (optionally only `userIds`). */
  async seasonPositions(
    seasonId: number,
    userIds?: string[],
  ): Promise<LadderPosition[]> {
    const filter: Record<string, unknown> = { seasonId };
    if (userIds) filter.userId = { $in: toObjectIds(userIds) };
    const rows = await this.rankModel
      .find(filter)
      .select({
        userId: 1,
        rank: 1,
        subTier: 1,
        rankXp: 1,
        lastRankedMatchAt: 1,
        updatedAt: 1,
      })
      .lean<
        Array<{
          userId: Types.ObjectId;
          rank: CrewRankPosition['rank'];
          subTier: number;
          rankXp: number;
          lastRankedMatchAt?: Date | null;
          updatedAt?: Date | null;
        }>
      >();
    return rows.map((row) => ({
      userId: String(row.userId),
      rank: row.rank,
      subTier: row.subTier,
      rankXp: row.rankXp,
      reachedAt: time(row.lastRankedMatchAt) || time(row.updatedAt),
    }));
  }

  /** Ranked matches each Captain was paid for in [since, until) (optionally only `userIds`). */
  async rankedMatchCounts(
    since: Date,
    until: Date,
    userIds?: string[],
  ): Promise<Map<string, number>> {
    const ids = userIds ? toObjectIds(userIds) : null;
    const scope = ids ? { 'participants.userId': { $in: ids } } : {};
    const rows = await this.matchModel.aggregate<{
      _id: Types.ObjectId;
      n: number;
    }>([
      {
        $match: {
          ...scope,
          ranked: true,
          endedAt: { $gte: since, $lt: until },
        },
      },
      { $unwind: '$participants' },
      {
        $match: {
          ...scope,
          'participants.settlement.paid': true,
          // Paid, then voided (Anti-Cheat #12, BF69): not counted any more.
          'participants.settlement.state': { $ne: 'voided' },
        },
      },
      { $group: { _id: '$participants.userId', n: { $sum: 1 } } },
    ]);
    const out = new Map<string, number>();
    for (const row of rows) out.set(String(row._id), row.n);
    return out;
  }

  /**
   * Settled matchmaking rows of one mode, oldest first (the same rows the
   * Profile Statistics read, M09), optionally inside a season window.
   */
  async statRows(
    gameModeId: string,
    since?: Date,
    until?: Date,
  ): Promise<StatSourceRow[]> {
    if (!Types.ObjectId.isValid(gameModeId)) return [];
    const modeOid = new Types.ObjectId(gameModeId);
    const createdAt: Record<string, Date> = {};
    if (since) createdAt.$gte = since;
    if (until) createdAt.$lt = until;
    const rows = await this.mpdModel.aggregate<{
      userId: Types.ObjectId;
      createdAt: Date;
      driftScore: number;
      longestDriftTime: number;
      position: number;
      dnfReason: number;
      isDraw: boolean;
    }>([
      {
        $match: {
          settled: true,
          voided: { $ne: true },
          roomType: RoomType.ONLINE_ROOM,
          ...(Object.keys(createdAt).length ? { createdAt } : {}),
        },
      },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          pipeline: [
            { $match: { gameMode: modeOid } },
            { $project: { _id: 1 } },
          ],
          as: 'mt',
        },
      },
      { $match: { 'mt.0': { $exists: true } } },
      { $sort: { createdAt: 1 } },
      {
        $project: {
          _id: 0,
          userId: 1,
          createdAt: 1,
          driftScore: { $ifNull: ['$driftScore', 0] },
          longestDriftTime: { $ifNull: ['$longestDriftTime', 0] },
          position: 1,
          dnfReason: { $ifNull: ['$dnfReason', 0] },
          isDraw: { $ifNull: ['$isDraw', false] },
        },
      },
    ]);
    return rows.map((row) => {
      const finished =
        Number(row.dnfReason ?? 0) === Number(DoNotFinishReason.NONE);
      // BF29: a finished draw (everyone 1st) keeps the run; a quit resets it.
      const draw = finished && row.isDraw === true;
      return {
        userId: String(row.userId),
        createdAt: time(row.createdAt),
        driftScore: Number(row.driftScore ?? 0),
        longestDriftTime: Number(row.longestDriftTime ?? 0),
        win: finished && !draw && row.position === 1,
        draw,
      };
    });
  }

  /**
   * Captains who can't be listed: staff accounts, blocked accounts and QA
   * test accounts (M26d; Customer Support #21: "excluded from all
   * leaderboards"). A deleted Captain (no user doc) stays, unnamed (Legal
   * Rule 3).
   */
  async hiddenUserIds(userIds: string[]): Promise<Set<string>> {
    const ids = toObjectIds(userIds);
    const out = new Set<string>();
    if (ids.length === 0) return out;
    const users = await this.rankModel.db
      .collection('users')
      .find(
        { _id: { $in: ids } },
        { projection: { _id: 1, role: 1, accStatus: 1, isTestAccount: 1 } },
      )
      .toArray();
    for (const user of users) {
      const role = user.role as UserRole | undefined;
      const status = user.accStatus as UserAccStatus | undefined;
      if (
        isStaffRole(role) ||
        user.isTestAccount === true ||
        (status != null && status !== UserAccStatus.ACTIVE)
      ) {
        out.add(String(user._id));
      }
    }
    return out;
  }

  /** Row cards: name, Player ID, photo, frames, title id, crew tag, live status. */
  async cards(userIds: string[]): Promise<Map<string, LadderCard>> {
    const ids = toObjectIds(userIds);
    const out = new Map<string, LadderCard>();
    if (ids.length === 0) return out;
    const db = this.rankModel.db;
    const [users, inventories, members] = await Promise.all([
      db
        .collection('users')
        .find(
          { _id: { $in: ids } },
          { projection: { _id: 1, playerId: 1, firstName: 1, liveStatus: 1 } },
        )
        .toArray(),
      db
        .collection('player-inventory')
        .find(
          { userId: { $in: ids } },
          {
            projection: {
              userId: 1,
              eqpAvatar: 1,
              eqpAvatarFrame: 1,
              eqpNameFrame: 1,
              eqpTitle: 1,
            },
          },
        )
        .toArray(),
      db
        .collection('crew-members')
        .find(
          { userId: { $in: ids } },
          { projection: { userId: 1, crewId: 1 } },
        )
        .toArray(),
    ]);
    const crewIds = [...new Set(members.map((m) => String(m.crewId)))];
    const crews = crewIds.length
      ? await db
          .collection('crews')
          .find(
            { _id: { $in: toObjectIds(crewIds) } },
            { projection: { _id: 1, tag: 1, emblemId: 1 } },
          )
          .toArray()
      : [];
    const userById = new Map(users.map((u) => [String(u._id), u]));
    const invByUser = new Map(inventories.map((i) => [String(i.userId), i]));
    const tagByCrew = new Map(
      crews.map((c) => [String(c._id), String(c.tag ?? '')]),
    );
    // Pre-M11 crews have no stored emblem: the default Rukn (CEM-001).
    const emblemByCrew = new Map(
      crews.map((c) => [String(c._id), Number(c.emblemId ?? 1)]),
    );
    const crewByUser = new Map(
      members.map((m) => [String(m.userId), String(m.crewId)]),
    );

    for (const id of userIds) {
      const user = userById.get(id);
      const inv = invByUser.get(id);
      const crewId = crewByUser.get(id);
      out.set(id, {
        userId: id,
        playerId: user ? String(user.playerId ?? '') : '',
        name: user ? String(user.firstName ?? '') : '',
        deleted: !user,
        // BF10: an empty slot is -1 (0 is a real item)
        // BF35: photo / frame never empty (PHO-S01 / PFR-S01)
        photoId: photoOrStarter(inv?.eqpAvatar),
        photoFrameId: frameOrStarter(inv?.eqpAvatarFrame),
        nameFrameId: Number(inv?.eqpNameFrame ?? -1),
        titleId: inv?.eqpTitle != null ? Number(inv.eqpTitle) : null,
        crewTag: crewId ? (tagByCrew.get(crewId) ?? null) || null : null,
        crewEmblemId:
          crewId && tagByCrew.get(crewId)
            ? (emblemByCrew.get(crewId) ?? null)
            : null,
        liveStatus: Number(user?.liveStatus ?? 0),
      });
    }
    return out;
  }

  /** R8: of `within` (board Captains), those whose name contains the text or whose Player ID is it. */
  async searchUserIds(text: string, within: string[]): Promise<string[]> {
    const q = text.trim();
    const ids = toObjectIds(within);
    if (!q || ids.length === 0) return [];
    const users = await this.rankModel.db
      .collection('users')
      .find(
        {
          _id: { $in: ids },
          $or: [
            { playerId: q },
            { firstName: { $regex: escapeRegex(q), $options: 'i' } },
          ],
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    return users.map((u) => String(u._id));
  }
}

function time(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : 0;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toObjectIds(ids: string[]): Types.ObjectId[] {
  return ids
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
}
