import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  Crew,
  CrewDocument,
  CrewEarnedEmblem,
  CrewVisibility,
} from '../schemas/crew.schema';
import {
  CrewNameBlock,
  CrewNameBlockDocument,
} from '../schemas/crew-name-block.schema';

export type CreateCrewRecord = {
  name: string;
  nameLower: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  crewCode: string;
  leaderId: string;
  memberCount: number;
};

@Injectable()
export class CrewRepository {
  constructor(
    @InjectModel(Crew.name)
    private readonly crewModel: Model<CrewDocument>,
    @InjectModel(CrewNameBlock.name)
    private readonly nameBlockModel: Model<CrewNameBlockDocument>,
  ) {}

  async create(data: CreateCrewRecord): Promise<CrewDocument> {
    const crew = new this.crewModel({
      ...data,
      leaderId: new Types.ObjectId(data.leaderId),
    });
    return await crew.save();
  }

  async findById(id: string): Promise<MongoEntity<Crew> | null> {
    return await this.crewModel.findById(id).lean();
  }

  async findByIds(ids: string[]): Promise<MongoEntity<Crew>[]> {
    if (ids.length === 0) return [];
    return await this.crewModel
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .lean();
  }

  async nameTaken(nameLower: string, exceptId?: string): Promise<boolean> {
    const doc = await this.crewModel
      .findOne({
        nameLower,
        ...(exceptId ? { _id: { $ne: new Types.ObjectId(exceptId) } } : {}),
      })
      .select({ _id: 1 })
      .lean();
    return !!doc;
  }

  /** A name removed by moderation (M21 round 2): blocked for every crew. */
  async nameBlocked(nameLower: string): Promise<boolean> {
    return (await this.nameBlockModel.exists({ nameLower })) !== null;
  }

  /**
   * Blocks a removed crew name. Returns the new row id, or `null` when the
   * name was already blocked (nothing written).
   */
  async blockName(row: {
    crewId: string;
    name: string;
    nameLower: string;
    removedBy: string;
    ref: string | null;
  }): Promise<string | null> {
    const res = await this.nameBlockModel.updateOne(
      { nameLower: row.nameLower },
      {
        $setOnInsert: {
          name: row.name,
          nameLower: row.nameLower,
          crewId: new Types.ObjectId(row.crewId),
          removedBy: new Types.ObjectId(row.removedBy),
          ref: row.ref,
        },
      },
      { upsert: true },
    );
    return res.upsertedId ? String(res.upsertedId) : null;
  }

  /** Takes back a block row whose crew rename did not happen. */
  async unblockName(id: string): Promise<void> {
    await this.nameBlockModel.deleteOne({ _id: new Types.ObjectId(id) });
  }

  async tagTaken(tag: string, exceptId?: string): Promise<boolean> {
    const doc = await this.crewModel
      .findOne({
        tag,
        ...(exceptId ? { _id: { $ne: new Types.ObjectId(exceptId) } } : {}),
      })
      .select({ _id: 1 })
      .lean();
    return !!doc;
  }

  async codeTaken(crewCode: string): Promise<boolean> {
    const doc = await this.crewModel
      .findOne({ crewCode })
      .select({ _id: 1 })
      .lean();
    return !!doc;
  }

  /** Exact crew code, public or private. */
  async findByCrewCode(crewCode: string): Promise<MongoEntity<Crew> | null> {
    return await this.crewModel.findOne({ crewCode }).lean();
  }

  /** Public directory. Empty query returns the fullest crews first. */
  async searchPublic(
    q: string | undefined,
    limit: number,
  ): Promise<MongoEntity<Crew>[]> {
    const filter: Record<string, unknown> = {
      visibility: CrewVisibility.PUBLIC,
    };
    const text = q?.trim();

    if (text) {
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { tag: { $regex: escaped, $options: 'i' } },
      ];
    }

    return await this.crewModel
      .find(filter)
      .sort({ memberCount: -1, name: 1 })
      .limit(limit)
      .lean();
  }

  async updateById(
    id: string,
    patch: Partial<
      Pick<
        Crew,
        | 'name'
        | 'nameLower'
        | 'tag'
        | 'emblemId'
        | 'visibility'
        | 'nameRemovedReason'
        | 'nameRemovedAt'
      >
    >,
  ): Promise<MongoEntity<Crew> | null> {
    return await this.crewModel
      .findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' })
      .lean();
  }

  async setLeaderId(
    id: string,
    leaderId: string,
  ): Promise<MongoEntity<Crew> | null> {
    return await this.crewModel
      .findByIdAndUpdate(
        id,
        { $set: { leaderId: new Types.ObjectId(leaderId) } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /**
   * Takes one member slot only while the crew is under `maxMembers` (R1), in
   * one write: two accepts at 29 / 30 cannot both pass. `maxMembers` 0 = no cap.
   */
  async incrementMemberCountBelow(
    id: string,
    maxMembers: number,
  ): Promise<MongoEntity<Crew> | null> {
    return await this.crewModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          ...(maxMembers > 0 ? { memberCount: { $lt: maxMembers } } : {}),
        },
        { $inc: { memberCount: 1 } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async decrementMemberCount(id: string): Promise<MongoEntity<Crew> | null> {
    return await this.crewModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), memberCount: { $gt: 1 } },
        { $inc: { memberCount: -1 } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /**
   * Adds season Tier emblems the Crew does not own yet. `equip` (the newest
   * one) becomes the equipped emblem when set. Returns false when nothing
   * was new.
   */
  async addEmblems(
    id: string,
    earned: CrewEarnedEmblem[],
    equip: number | null,
  ): Promise<boolean> {
    if (earned.length === 0) return false;
    const seasonId = earned[0].seasonId;
    const tiers = earned.map((e) => e.tier);
    const result = await this.crewModel.updateOne(
      {
        _id: new Types.ObjectId(id),
        emblems: { $not: { $elemMatch: { seasonId, tier: { $in: tiers } } } },
      },
      {
        $push: { emblems: { $each: earned } },
        ...(equip !== null ? { $set: { emblemId: equip } } : {}),
      },
    );
    return result.modifiedCount > 0;
  }

  /** Top 10 stamp, once per season. */
  async addStamp(id: string, seasonId: number, place: number): Promise<void> {
    await this.crewModel.updateOne(
      { _id: new Types.ObjectId(id), 'stamps.seasonId': { $ne: seasonId } },
      { $push: { stamps: { seasonId, place } } },
    );
  }

  async incCrewExp(id: string, exp: number): Promise<void> {
    await this.crewModel.updateOne(
      { _id: new Types.ObjectId(id) },
      { $inc: { crewExp: exp } },
    );
  }

  /**
   * BF69: takes a voided match's EXP off the Crew once (never below 0).
   * Returns what was taken, also when an earlier call took it.
   */
  async takeBackExp(
    id: string,
    entry: { matchId: string; userId: string; exp: number },
  ): Promise<number> {
    const _id = new Types.ObjectId(id);
    const { matchId, userId, exp } = entry;
    const current = { $ifNull: ['$crewExp', 0] };
    const before = await this.crewModel
      .findOneAndUpdate(
        { _id, expReversals: { $not: { $elemMatch: { matchId, userId } } } },
        [
          {
            $set: {
              crewExp: { $max: [0, { $subtract: [current, exp] }] },
              expReversals: {
                $concatArrays: [
                  { $ifNull: ['$expReversals', []] },
                  [{ matchId, userId, exp: { $min: [exp, current] } }],
                ],
              },
            },
          },
        ],
        { returnDocument: 'before', updatePipeline: true },
      )
      .lean<{ crewExp?: number }>();
    if (before) return Math.min(exp, before.crewExp ?? 0);
    const row = await this.crewModel
      .findOne({ _id })
      .select('+expReversals')
      .lean<Pick<Crew, 'expReversals'>>();
    return (
      row?.expReversals?.find(
        (r) => r.matchId === matchId && r.userId === userId,
      )?.exp ?? 0
    );
  }

  async deleteById(id: string): Promise<void> {
    await this.crewModel.deleteOne({ _id: new Types.ObjectId(id) });
  }
}
