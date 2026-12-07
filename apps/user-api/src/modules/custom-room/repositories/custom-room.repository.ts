import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, UpdateQuery } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { CustomRoom, CustomRoomDocument } from '../schemas/custom-room.schema';
import type { RoomMode, RoomState } from '../types/custom-room.types';

export type RoomRow = MongoEntity<CustomRoom>;
export type RoomUpdate = Omit<UpdateQuery<CustomRoomDocument>, '$inc'> & {
  $inc?: Record<string, number>;
};

const oid = (id: string) => new Types.ObjectId(id);
const ACTIVE = { $in: ['waiting', 'starting', 'live'] as RoomState[] };

/** Duplicate key on insert or update (Room ID taken, Captain already in a room). */
export class RoomDuplicateError extends Error {
  constructor(readonly index: 'code' | 'member') {
    super(`duplicate ${index}`);
  }
}

function duplicate(err: unknown): RoomDuplicateError | null {
  const e = err as { code?: number; message?: string };
  if (e?.code !== 11000) return null;
  return new RoomDuplicateError(
    String(e.message ?? '').includes('activeMembers') ? 'member' : 'code',
  );
}

@Injectable()
export class CustomRoomRepository {
  constructor(
    @InjectModel(CustomRoom.name)
    private readonly model: Model<CustomRoomDocument>,
  ) {}

  /** Throws `RoomDuplicateError` when the Room ID or a member is taken. */
  async insert(doc: Omit<CustomRoom, 'rev'>): Promise<RoomRow> {
    try {
      const [created] = await this.model.create([{ ...doc, rev: 0 }]);
      return created.toObject();
    } catch (err) {
      throw duplicate(err) ?? err;
    }
  }

  findById(id: Types.ObjectId | string): Promise<RoomRow | null> {
    return this.model.findById(id).lean<RoomRow>();
  }

  findActiveByCode(code: string): Promise<RoomRow | null> {
    return this.model.findOne({ activeCode: code }).lean<RoomRow>();
  }

  findActiveByMember(userId: string): Promise<RoomRow | null> {
    return this.model.findOne({ activeMembers: oid(userId) }).lean<RoomRow>();
  }

  /** Active rooms of these players (friend join, R31). */
  findActiveByMembers(userIds: string[]): Promise<RoomRow[]> {
    if (userIds.length === 0) return Promise.resolve([]);
    return this.model
      .find({ activeMembers: { $in: userIds.map(oid) } })
      .lean<RoomRow[]>();
  }

  /** The active room a Captain is spectating (Replay #8, G08). */
  findActiveBySpectator(userId: string): Promise<RoomRow | null> {
    return this.model
      .findOne({ 'spectators.userId': oid(userId), state: ACTIVE })
      .lean<RoomRow>();
  }

  /** Spectator heartbeat; no CAS (only `seenAt`). */
  async touchSpectator(id: Types.ObjectId, userId: string, at: Date) {
    await this.model.updateOne(
      { _id: id, 'spectators.userId': oid(userId) },
      { $set: { 'spectators.$.seenAt': at } },
    );
  }

  findByInvite(inviteId: string): Promise<RoomRow | null> {
    return this.model.findOne({ 'invites.id': inviteId }).lean<RoomRow>();
  }

  /**
   * ROOM-01 rows (R13/R14): rooms a Captain can join now (players in, a free
   * slot; timed modes before Start, Drift Club any time), most open slots
   * first, then newest. Filtered and sorted before the limit, so full or
   * started rooms never push an open one off the list. Several modes (the
   * `all` tab) make one list under one limit, each mode with its own rule.
   */
  listOpen(
    modes: readonly { mode: RoomMode; timed: boolean }[],
    limit: number,
  ): Promise<RoomRow[]> {
    const byMode = modes.map(({ mode, timed }) => ({
      mode,
      state: timed ? 'waiting' : ACTIVE,
    }));
    return this.model
      .aggregate<RoomRow>([
        {
          $match: {
            ...(byMode.length === 1 ? byMode[0] : { $or: byMode }),
            'members.0': { $exists: true },
            $expr: { $lt: [{ $size: '$members' }, '$capacity'] },
          },
        },
        {
          $addFields: {
            _open: { $subtract: ['$capacity', { $size: '$members' }] },
          },
        },
        { $sort: { _open: -1, createdAt: -1 } },
        { $limit: limit },
        { $unset: '_open' },
      ])
      .exec();
  }

  /** Every active room (sweep: empty rooms, silent members, mode switched off). */
  findAllActive(limit: number): Promise<RoomRow[]> {
    return this.model
      .find({ state: ACTIVE })
      .sort({ updatedAt: 1 })
      .limit(limit)
      .lean<RoomRow[]>();
  }

  /**
   * Compare-and-set on `rev`; null on a lost race. Throws
   * `RoomDuplicateError('member')` when a joining Captain is in another room.
   */
  async casUpdate(
    id: Types.ObjectId,
    rev: number,
    update: RoomUpdate,
  ): Promise<RoomRow | null> {
    const { $inc, ...rest } = update;
    try {
      return await this.model
        .findOneAndUpdate(
          { _id: id, rev },
          { ...rest, $inc: { ...($inc ?? {}), rev: 1 } },
          { returnDocument: 'after' },
        )
        .lean<RoomRow>();
    } catch (err) {
      throw duplicate(err) ?? err;
    }
  }

  /** Lobby heartbeat; no CAS (only `seenAt`). */
  async touchMember(id: Types.ObjectId, userId: string, at: Date) {
    await this.model.updateOne(
      { _id: id, 'members.userId': oid(userId) },
      { $set: { 'members.$.seenAt': at } },
    );
  }

  /** Test / dev clean-up. */
  async deleteByMembers(userIds: Types.ObjectId[]): Promise<number> {
    const res = await this.model.deleteMany({
      'members.userId': { $in: userIds },
    });
    return res.deletedCount ?? 0;
  }
}
