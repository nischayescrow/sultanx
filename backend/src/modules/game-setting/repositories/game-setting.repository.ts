import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { Language } from '@/types/common.type';
import { GameSetting, GameSettingDocument } from '../schemas/game-setting.schema';
import { CreateGameSettingDto } from '../dto/create-game-setting.dto';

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
    userId: Types.ObjectId | string,
  ): Promise<GameSettingDocument | null> {
    const isObjectId = isObjectIdOrHexString(userId);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    const findSetting = await this.gameSettingModel.findOne(
      {
        userId,
      },
      {
        _id: 1,
        userId: 1,
        gameplay: 1,
        controls: 1,
        graphics: 1,
        sound: 1,
      },
    );

    return findSetting;
  }

  async findLanguagesByUserIds(
    userIds: string[],
  ): Promise<{ userId: string; language: Language }[]> {
    const objectIds = userIds
      .filter((id) => isObjectIdOrHexString(id))
      .map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return [];

    const rows = await this.gameSettingModel
      .find(
        { userId: { $in: objectIds } },
        { userId: 1, 'gameplay.language': 1 },
      )
      .lean();

    return rows.map((row) => ({
      userId: String(row.userId),
      language: row.gameplay?.language ?? Language.ENGLISH,
    }));
  }

  async delete(id: string): Promise<GameSettingDocument | null> {
    return await this.gameSettingModel.findByIdAndDelete(id);
  }

  async deleteByUserId(userId: string): Promise<GameSettingDocument | null> {
    if (!isObjectIdOrHexString(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    return this.gameSettingModel.findOneAndDelete({ userId });
  }
}
