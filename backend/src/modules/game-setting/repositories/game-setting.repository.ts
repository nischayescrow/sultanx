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

  private DEFAULT_FIELDS = {
    _id: 1,
    user_id: 1,
    gameplay: 1,
    controls: 1,
    graphics: 1,
    sound: 1,
  };

  async create(
    id: string,
    data: CreateGameSettingDto,
  ): Promise<GameSettingDocument> {
    const finalData = { ...data, user_id: id };
    const config = new this.gameSettingModel(finalData);
    return await config.save();
  }

  async findByUserId(
    userId: Types.ObjectId | string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameSetting>> {
    try {
      const query = this.gameSettingModel.findOne({
        userId,
      });

      if (projection) {
        query.select(projection);
      } else {
        query.select(this.DEFAULT_FIELDS);
      }

      const findDoc = await query.lean();

      if (!findDoc) {
        throw new NotFoundException('Game setting do not found!');
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserLang(userId: Types.ObjectId | string): Promise<Language> {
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
      } else {
        query.select(this.DEFAULT_FIELDS);
      }

      const findDoc = await query.lean();

      if (!findDoc) {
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
      } else {
        query.select(this.DEFAULT_FIELDS);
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
}
