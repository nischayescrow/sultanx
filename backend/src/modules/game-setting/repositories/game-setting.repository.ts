import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  GameSetting,
  GameSettingDocument,
  Language,
} from '../schemas/game-setting.schema';
import { CreateGameSettingDto } from '../dto/create-game-setting.dto';
import { UpdateGameSettingDto } from '../dto/update-game-setting.dto';
import { toDotNotation } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class GameSettingRepository {
  constructor(
    @InjectModel(GameSetting.name)
    private gameSettingModel: Model<GameSettingDocument>,
  ) {}

  async create(
    id: string,
    data: CreateGameSettingDto,
  ): Promise<GameSettingDocument> {
    const finalData = { ...data, userId: id };
    const config = new this.gameSettingModel(finalData);
    return await config.save();
  }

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

  async update(
    id: string,
    data: UpdateGameSettingDto,
  ): Promise<GameSettingDocument | null> {
    try {
      const dotUpdate = toDotNotation(data);

      const updatedGameSettings = await this.gameSettingModel.findByIdAndUpdate(
        id,
        { $set: dotUpdate },
        { returnDocument: 'after' },
      );

      return updatedGameSettings;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async delete(id: string): Promise<GameSettingDocument | null> {
    try {
      return await this.gameSettingModel.findByIdAndDelete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(userId: string) {
    return await this.gameSettingModel.deleteMany({
      userId,
    });
  }
}
