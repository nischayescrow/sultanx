import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  RewardGrant,
  RewardGrantDocument,
  RewardGrantItemStatus,
  RewardGrantKind,
  RewardGrantRc,
  RewardGrantStatus,
  RewardSeasonRun,
  RewardSeasonRunDocument,
} from '../schemas/reward-grant.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

export type RewardGrantRow = MongoEntity<RewardGrant>;
export type RewardSeasonRunRow = MongoEntity<RewardSeasonRun>;

export type RewardGrantInsert = {
  userId: string;
  kind: RewardGrantKind;
  grantKey: string;
  rcBase: number | null;
  itemCode: string | null;
  meta: Record<string, unknown>;
};

@Injectable()
export class RewardGrantRepository {
  constructor(
    @InjectModel(RewardGrant.name)
    private readonly model: Model<RewardGrantDocument>,
    @InjectModel(RewardSeasonRun.name)
    private readonly runs: Model<RewardSeasonRunDocument>,
  ) {}

  /**
   * Writes the pending grant for `grantKey`. The unique index makes the first
   * writer win; later callers get `inserted: false` and the winner's row.
   */
  async insertPending(
    data: RewardGrantInsert,
  ): Promise<{ row: RewardGrantRow; inserted: boolean }> {
    try {
      const doc = await this.model.create({
        userId: new Types.ObjectId(data.userId),
        kind: data.kind,
        grantKey: data.grantKey,
        status: RewardGrantStatus.PENDING,
        rc:
          data.rcBase !== null
            ? {
                base: data.rcBase,
                granted: null,
                prosperityIndex: null,
                transactionId: null,
              }
            : null,
        item: data.itemCode
          ? {
              itemCode: data.itemCode,
              status: RewardGrantItemStatus.PENDING,
              assetType: null,
              assetId: null,
            }
          : null,
        meta: data.meta,
      });
      return { row: doc.toObject(), inserted: true };
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const row = await this.findByKey(data.grantKey);
        if (row) return { row, inserted: false };
      }
      throw error;
    }
  }

  async findByKey(grantKey: string): Promise<RewardGrantRow | null> {
    return this.model.findOne({ grantKey }).lean<RewardGrantRow>();
  }

  async findByUser(
    userId: string,
    kind?: RewardGrantKind,
  ): Promise<RewardGrantRow[]> {
    return this.model
      .find({
        userId: new Types.ObjectId(userId),
        ...(kind ? { kind } : {}),
      })
      .sort({ _id: 1 })
      .lean<RewardGrantRow[]>();
  }

  /** True when another grant row already gave (or holds for backfill) this item. */
  async hasItem(
    userId: string,
    itemCode: string,
    exceptKey: string,
  ): Promise<boolean> {
    const row = await this.model.exists({
      userId: new Types.ObjectId(userId),
      grantKey: { $ne: exceptKey },
      'item.itemCode': itemCode,
      'item.status': {
        $in: [
          RewardGrantItemStatus.GRANTED,
          RewardGrantItemStatus.PENDING_CATALOG,
        ],
      },
    });
    return row !== null;
  }

  /** Items of this id prefix (e.g. 'RNC-') given to the player or held for the catalog backfill. */
  async countItems(userId: string, itemPrefix: string): Promise<number> {
    return this.model.countDocuments({
      userId: new Types.ObjectId(userId),
      'item.itemCode': { $regex: `^${itemPrefix}` },
      'item.status': {
        $in: [
          RewardGrantItemStatus.GRANTED,
          RewardGrantItemStatus.PENDING_CATALOG,
        ],
      },
    });
  }

  async setRc(id: Types.ObjectId | string, rc: RewardGrantRc): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { rc } });
  }

  async setItem(
    id: Types.ObjectId | string,
    item: NonNullable<RewardGrant['item']>,
  ): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { item } });
  }

  /**
   * Rows a data migration moved back to `pending` with an item still to grant
   * (`meta.rewrite` = the migration tag, e.g. BF30 bf30S1GrantRewrite), oldest
   * first.
   */
  async findRewrittenPending(
    kind: RewardGrantKind,
    rewrite: string,
    limit: number,
  ): Promise<RewardGrantRow[]> {
    return this.model
      .find({
        kind,
        status: RewardGrantStatus.PENDING,
        'item.status': RewardGrantItemStatus.PENDING,
        'meta.rewrite': rewrite,
      })
      .sort({ _id: 1 })
      .limit(limit)
      .lean<RewardGrantRow[]>();
  }

  // ─── Level item hand-over (BF71, Level Rewards #14) ────────────────────

  /** Level rows waiting for their item, of these levels: lowest level first. */
  async findWaitingLevels(
    levels: readonly number[],
    limit: number,
  ): Promise<RewardGrantRow[]> {
    if (!levels.length) return [];
    return this.model
      .find({
        kind: RewardGrantKind.LEVEL_UP,
        'item.status': RewardGrantItemStatus.PENDING_CATALOG,
        'meta.level': { $in: [...levels] },
      })
      .sort({ 'meta.level': 1, _id: 1 })
      .limit(limit)
      .lean<RewardGrantRow[]>();
  }

  /**
   * Moves a waiting row to its item, marked as a hand-over in progress. Null
   * when the row isn't waiting any more (another instance took it).
   */
  async startHandOver(
    id: Types.ObjectId | string,
    itemCode: string,
    at: Date,
  ): Promise<RewardGrantRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, 'item.status': RewardGrantItemStatus.PENDING_CATALOG },
        [
          {
            $set: {
              status: RewardGrantStatus.PENDING,
              'meta.handOver': {
                from: '$item.itemCode',
                at: { $literal: at },
                done: false,
              },
              item: {
                itemCode: { $literal: itemCode },
                status: RewardGrantItemStatus.PENDING,
                assetType: null,
                assetId: null,
              },
            },
          },
        ],
        { returnDocument: 'after', updatePipeline: true },
      )
      .lean<RewardGrantRow>();
  }

  /** Hand-overs started before `before` and not finished, oldest first. */
  async findUnfinishedHandOvers(
    before: Date,
    limit: number,
  ): Promise<RewardGrantRow[]> {
    return this.model
      .find({
        'meta.handOver.done': false,
        'meta.handOver.at': { $lt: before },
      })
      .sort({ 'meta.handOver.at': 1 })
      .limit(limit)
      .lean<RewardGrantRow[]>();
  }

  /** The item and its Inbox message are with the Captain. */
  async finishHandOver(id: Types.ObjectId | string): Promise<void> {
    await this.model.updateOne(
      { _id: id },
      { $set: { 'meta.handOver.done': true } },
    );
  }

  /** A failed hand-over goes to the back of the queue. */
  async postponeHandOver(id: Types.ObjectId | string, at: Date): Promise<void> {
    await this.model.updateOne(
      { _id: id, 'meta.handOver.done': false },
      { $set: { 'meta.handOver.at': at }, $inc: { 'meta.handOver.tries': 1 } },
    );
  }

  /** The item left the catalog in between: the row waits again. */
  async cancelHandOver(id: Types.ObjectId | string): Promise<void> {
    await this.model.updateOne(
      { _id: id, 'meta.handOver.done': false },
      {
        $set: {
          status: RewardGrantStatus.COMPLETE,
          'item.status': RewardGrantItemStatus.PENDING_CATALOG,
        },
        $unset: { 'meta.handOver': '' },
      },
    );
  }

  async complete(id: Types.ObjectId | string): Promise<RewardGrantRow | null> {
    return this.model
      .findByIdAndUpdate(
        id,
        { $set: { status: RewardGrantStatus.COMPLETE } },
        { returnDocument: 'after' },
      )
      .lean<RewardGrantRow>();
  }

  /** Achievement tier grants per (achievement, tier): one row per player (ADM-46 stats). */
  async countAchievementTiers(): Promise<
    { achId: string; tier: number; players: number }[]
  > {
    const rows = await this.model.aggregate<{
      _id: { achId: string; tier: number };
      players: number;
    }>([
      { $match: { kind: RewardGrantKind.ACHIEVEMENT_TIER } },
      {
        $group: {
          _id: { achId: '$meta.achId', tier: '$meta.tier' },
          players: { $sum: 1 },
        },
      },
    ]);
    return rows.map((r) => ({
      achId: r._id.achId,
      tier: r._id.tier,
      players: r.players,
    }));
  }

  // ─── Season-end trail runs ─────────────────────────────────────────────

  async findRun(seasonId: number): Promise<RewardSeasonRunRow | null> {
    return this.runs.findOne({ seasonId }).lean<RewardSeasonRunRow>();
  }

  /** Starts (or resumes) the season's run; a finished run is returned as is. */
  async startRun(seasonId: number): Promise<RewardSeasonRunRow> {
    const row = await this.runs
      .findOneAndUpdate(
        { seasonId },
        {
          $setOnInsert: {
            seasonId,
            status: 'running',
            eligible: 0,
            granted: 0,
            pendingCatalog: 0,
            finishedAt: null,
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<RewardSeasonRunRow>();
    return row;
  }

  async finishRun(
    seasonId: number,
    counts: { eligible: number; granted: number; pendingCatalog: number },
    at: Date,
  ): Promise<RewardSeasonRunRow | null> {
    return this.runs
      .findOneAndUpdate(
        { seasonId },
        { $set: { status: 'done', ...counts, finishedAt: at } },
        { returnDocument: 'after' },
      )
      .lean<RewardSeasonRunRow>();
  }

  /** Account deletion: every grant row of this Captain. */
  deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    return this.model
      .deleteMany({ userId: new Types.ObjectId(userId) })
      .exec()
      .then((r) => ({ deletedCount: r.deletedCount ?? 0 }));
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
