import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  RecentPlayer,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';
import { CreateRecentPlayerDto } from '../dto/create-recent-player.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class RecentPlayerRepository {
  private readonly logger = new Logger(RecentPlayerRepository.name);

  constructor(
    @InjectModel(RecentPlayer.name)
    private readonly recentPlayerModel: Model<RecentPlayerDocument>,
  ) {}

  /** Persist a directed recent-player relationship. */
  async create(
    data: CreateRecentPlayerDto & { userId: string },
  ): Promise<RecentPlayerDocument> {
    const recentPlayer = new this.recentPlayerModel(data);
    try {
      return await recentPlayer.save();
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        throw new ConflictException(
          'Recent player relationship already exists!',
        );
      }
      throw error;
    }
  }

  /** Load recent-player doc by id; throws when missing. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Recent player id is invalid: "${id}"`);
      throw new NotFoundException('Recent player not found!');
    }

    const query = this.recentPlayerModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(`Recent player not found for id=${id}`);
      throw new NotFoundException('Recent player not found!');
    }

    return findDoc;
  }

  /**
   * The player's own rows, last encounter first (cap 50 unless all). `all`
   * also returns rows other players own about them (account wipe).
   */
  async findAllRecentPlayers(
    userId: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>[]> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      this.logger.warn(`Recent player userId is invalid: "${userId}"`);
      throw new NotFoundException('Recent player not found!');
    }

    const query = this.recentPlayerModel
      .find(
        all ? { $or: [{ userId }, { recentPlayerId: userId }] } : { userId },
      )
      .sort({ metAt: -1, createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(50);
    }

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Find relationship regardless of which side stored the edge. */
  async findByRecentPlayerId(
    userId: string,
    recentPlayerId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RecentPlayer>> {
    if (
      !userId ||
      !recentPlayerId ||
      !Types.ObjectId.isValid(userId) ||
      !Types.ObjectId.isValid(recentPlayerId)
    ) {
      this.logger.warn(
        `Recent player pair ids invalid: userId="${userId}" recentPlayerId="${recentPlayerId}"`,
      );
      throw new NotFoundException('Recent player not found!');
    }

    const query = this.recentPlayerModel.findOne({
      $or: [
        { userId, recentPlayerId },
        { userId: recentPlayerId, recentPlayerId: userId },
      ],
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(
        `Recent player not found for userId=${userId} recentPlayerId=${recentPlayerId}`,
      );
      throw new NotFoundException('Recent player not found!');
    }

    return findDoc;
  }

  /** Records an encounter on `ownerId`'s list: new row, or the existing one moves to the top. */
  async touch(
    ownerId: string,
    otherId: string,
    gameModeId: string | null,
    metAt: Date,
    metaData?: Record<string, unknown>,
  ): Promise<void> {
    const filter = {
      userId: new Types.ObjectId(ownerId),
      recentPlayerId: new Types.ObjectId(otherId),
    };
    const update = {
      $set: {
        metAt,
        gameModeId:
          gameModeId && Types.ObjectId.isValid(gameModeId)
            ? new Types.ObjectId(gameModeId)
            : null,
        recentActivity: 1,
        ...(metaData ? { metaData } : {}),
      },
    };
    try {
      await this.recentPlayerModel.updateOne(filter, update, { upsert: true });
    } catch (error) {
      // Two upserts at once: the other insert won; apply ours as an update.
      if (!isMongoDuplicateKeyError(error)) throw error;
      await this.recentPlayerModel.updateOne(filter, update);
    }
  }

  /** Keeps only the newest `keep` rows the player owns (R17). */
  async trimOwner(ownerId: string, keep: number): Promise<number> {
    const stale = await this.recentPlayerModel
      .find({ userId: new Types.ObjectId(ownerId) })
      .sort({ metAt: -1, createdAt: -1, _id: -1 })
      .skip(keep)
      .select({ _id: 1 })
      .lean();
    if (stale.length === 0) return 0;
    const res = await this.recentPlayerModel.deleteMany({
      _id: { $in: stale.map((r) => r._id) },
    });
    return res.deletedCount ?? 0;
  }

  /** Hard-delete one recent-player document. */
  async delete(id: string): Promise<RecentPlayerDocument | null> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Recent player id is invalid on delete: "${id}"`);
      return null;
    }

    return await this.recentPlayerModel.findByIdAndDelete(id);
  }

  /** Delete every edge touching the user (owner or counterparty). */
  async deleteAllForUser(userId: string): Promise<{ deletedCount: number }> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      this.logger.warn(
        `Recent player userId is invalid on deleteAllForUser: "${userId}"`,
      );
      return { deletedCount: 0 };
    }

    const result = await this.recentPlayerModel.deleteMany({
      $or: [{ userId }, { recentPlayerId: userId }],
    });

    return { deletedCount: result.deletedCount ?? 0 };
  }
}
