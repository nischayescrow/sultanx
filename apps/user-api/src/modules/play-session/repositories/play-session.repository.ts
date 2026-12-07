import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  PlaySession,
  PlaySessionDocument,
} from '../schemas/play-session.schema';
import {
  PlaySessionCloseReason,
  PlaySessionOpenReason,
} from '../types/play-session.types';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

export type PlaySessionRow = MongoEntity<PlaySession> & { _id: string };

@Injectable()
export class PlaySessionRepository {
  constructor(
    @InjectModel(PlaySession.name)
    private readonly model: Model<PlaySessionDocument>,
  ) {}

  findOpen(userId: string): Promise<PlaySessionRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId), open: true })
      .lean<PlaySessionRow>();
  }

  findById(id: string): Promise<PlaySessionRow | null> {
    return this.model.findById(id).lean<PlaySessionRow>();
  }

  /** Inserts an open session; false when the player already has one (race). */
  async insertOpen(input: {
    id: string;
    userId: string;
    reason: PlaySessionOpenReason;
    at: Date;
  }): Promise<boolean> {
    try {
      await this.model.create([
        {
          _id: input.id,
          userId: new Types.ObjectId(input.userId),
          open: true,
          openReason: input.reason,
          startedAt: input.at,
          lastSeenAt: input.at,
        },
      ]);
      return true;
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return false;
      throw err;
    }
  }

  /**
   * Moves `lastSeenAt` forward only while the session is open and was seen
   * after `activeSince` (i.e. not idle). Returns false when it went idle.
   */
  async touchIfActive(
    id: string,
    activeSince: Date,
    at: Date,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      { _id: id, open: true, lastSeenAt: { $gt: activeSince } },
      { $max: { lastSeenAt: at } },
    );
    return res.matchedCount === 1;
  }

  async close(
    id: string,
    reason: PlaySessionCloseReason,
    at: Date,
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, open: true },
      { $set: { open: false, closedAt: at, closeReason: reason } },
    );
  }

  /** Account purge: every session of the player, open or closed. */
  async deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return { deletedCount: res.deletedCount };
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
