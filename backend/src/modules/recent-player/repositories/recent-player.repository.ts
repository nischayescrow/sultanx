import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import {
  RecentPlayer,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';

@Injectable()
export class RecentPlayerRepository {
  constructor(
    @InjectModel(RecentPlayer.name)
    private readonly recentPlayerModel: Model<RecentPlayerDocument>,
  ) {}

  /** Purge rows where user is owner or the listed recent player. */
  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const oid = new Types.ObjectId(userId);
    const result = await this.recentPlayerModel.deleteMany({
      $or: [{ userId: oid }, { recentPlayerId: oid }],
    });
    return result.deletedCount ?? 0;
  }
}
