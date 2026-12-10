import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  GameSetting,
  GameSettingDocument,
  HudLayout,
  Language,
} from '../schemas/game-setting.schema';
import { CreateGameSettingDto } from '../dto/create-game-setting.dto';
import { UpdateGameSettingDto } from '../dto/update-game-setting.dto';
import { toDotNotation } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class GameSettingRepository {
  constructor(
    @InjectModel(GameSetting.name)
    private gameSettingModel: Model<GameSettingDocument>,
  ) {}

  /** Inserts settings with `userId` set to the owning account id. */
  async create(
    id: string,
    data: CreateGameSettingDto,
  ): Promise<GameSettingDocument> {
    const finalData = { ...data, userId: id };
    const config = new this.gameSettingModel(finalData);
    try {
      return await config.save();
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        throw new ConflictException(
          'User already have Game settings document!',
        );
      }
      throw error;
    }
  }

  /** Loads the settings document for a user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameSetting>> {
    try {
      const query = this.gameSettingModel.findOne({
        userId,
      });

      if (projection) {
        query.select(projection);
      }

      const findDoc = await query.lean();

      if (!findDoc) {
        console.log('Game setting do not found!', userId);
        throw new NotFoundException('Game setting do not found!');
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Reads gameplay.language from Mongo, falling back to env default. */
  async getUserLang(userId: string): Promise<Language> {
    try {
      const findLangauge = await this.gameSettingModel
        .findOne({
          userId,
        })
        .select(`gameplay.language`)
        .lean();

      return findLangauge
        ? findLangauge.gameplay.language
        : (process.env.DEFAULT_LANGUAGE! as Language);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Bulk fetch of gameplay language per user id. */
  async getUsersLang(userIds: string[]): Promise<Map<string, Language>> {
    if (userIds.length === 0) return new Map();

    const settings = await this.gameSettingModel
      .find({ userId: { $in: userIds } })
      .select('userId gameplay.language')
      .lean();

    return new Map(
      settings.map((setting) => [
        String(setting.userId),
        setting.gameplay.language,
      ]),
    );
  }

  /** Loads settings by Mongo document id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameSetting>> {
    try {
      const query = this.gameSettingModel.findOne({
        _id: id,
      });

      if (projection) {
        query.select(projection);
      }

      const findDoc = await query.lean();

      if (!findDoc) {
        console.log('Game setting do not found!', id);
        throw new NotFoundException('Game setting do not found!');
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns every settings document (admin tooling). */
  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameSetting>[]> {
    try {
      const query = this.gameSettingModel.find({});

      if (projection) {
        query.select(projection);
      }

      const findDoc = await query.lean();

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies nested settings updates via dot-notation `$set` (owner-scoped). */
  async update(
    id: string,
    userId: string,
    data: UpdateGameSettingDto,
  ): Promise<GameSettingDocument | null> {
    try {
      const dotUpdate = toDotNotation(data);

      const updatedGameSettings = await this.gameSettingModel.findOneAndUpdate(
        { _id: id, userId },
        { $set: dotUpdate },
        { returnDocument: 'after' },
      );

      return updatedGameSettings;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * BF44: writes the whole HUD layout only when no layout is stored or the
   * stored one is not newer. Null = the stored copy is newer (or no doc).
   */
  async setHudLayoutIfNewer(
    id: string,
    userId: string,
    layout: HudLayout,
  ): Promise<GameSettingDocument | null> {
    return this.gameSettingModel.findOneAndUpdate(
      {
        _id: id,
        userId,
        $or: [
          { hudLayout: null },
          { 'hudLayout.updatedAt': { $lte: layout.updatedAt } },
        ],
      },
      { $set: { hudLayout: layout } },
      { returnDocument: 'after' },
    );
  }

  /** Deletes a settings document by id. */
  async delete(id: string): Promise<GameSettingDocument | null> {
    try {
      return await this.gameSettingModel.findByIdAndDelete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes all settings rows for a user. */
  async deleteByUserId(userId: string) {
    return await this.gameSettingModel.deleteMany({
      userId,
    });
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.gameSettingModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
