import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlayerBlock,
  PlayerBlockDocument,
} from '../schemas/player-block.schema';

@Injectable()
export class PlayerBlockRepository {
  constructor(
    @InjectModel(PlayerBlock.name)
    private readonly model: Model<PlayerBlockDocument>,
  ) {}

  /** Inserts the block; a repeat block is a no-op. True when it was new. */
  async upsert(blockerId: string, blockedId: string): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        blockerId: new Types.ObjectId(blockerId),
        blockedId: new Types.ObjectId(blockedId),
      },
      { $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
    return res.upsertedCount > 0;
  }

  /** True when a row was removed. */
  async remove(blockerId: string, blockedId: string): Promise<boolean> {
    const res = await this.model.deleteOne({
      blockerId: new Types.ObjectId(blockerId),
      blockedId: new Types.ObjectId(blockedId),
    });
    return res.deletedCount > 0;
  }

  async exists(blockerId: string, blockedId: string): Promise<boolean> {
    const doc = await this.model.exists({
      blockerId: new Types.ObjectId(blockerId),
      blockedId: new Types.ObjectId(blockedId),
    });
    return doc !== null;
  }

  /** Ids this player blocked, newest first. */
  async listBlocked(blockerId: string): Promise<string[]> {
    const rows = await this.model
      .find({ blockerId: new Types.ObjectId(blockerId) })
      .sort({ createdAt: -1, _id: -1 })
      .select({ blockedId: 1 })
      .lean();
    return rows.map((r) => String(r.blockedId));
  }

  /** Ids of players who blocked this player. */
  async listBlockers(blockedId: string): Promise<string[]> {
    const rows = await this.model
      .find({ blockedId: new Types.ObjectId(blockedId) })
      .select({ blockerId: 1 })
      .lean();
    return rows.map((r) => String(r.blockerId));
  }

  /** Account wipe: every row where the user is either side. */
  async deleteByUserId(userId: string): Promise<void> {
    const id = new Types.ObjectId(userId);
    await this.model.deleteMany({
      $or: [{ blockerId: id }, { blockedId: id }],
    });
  }
}
