import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  Controls,
  GameSetting,
  GameSettingDocument,
  Language,
} from '../schemas/game-setting.schema';
import { CreateGameSettingDto } from '../dto/create-game-setting.dto';
import {
  UpdateControlSettingDto,
  UpdateGameSettingDto,
} from '../dto/update-game-setting.dto';
import { UserService } from '@/modules/user/user.service';
import { toDotNotation } from '@/utils/helperFunctions';

@Injectable()
export class GameSettingRepository {
  constructor(
    @InjectModel(GameSetting.name)
    private gameSettingModel: Model<GameSettingDocument>,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async create(
    id: string,
    data: CreateGameSettingDto,
  ): Promise<GameSettingDocument> {
    const finalData = { ...data, user_id: id };
    const config = new this.gameSettingModel(finalData);
    return await config.save();
  }

  async findByUserId(
    user_id: Types.ObjectId | string,
  ): Promise<GameSettingDocument | null> {
    const isObjectId = isObjectIdOrHexString(user_id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user user_id!');
    }

    const findUser = await this.userService.findById(String(user_id));

    // console.log('findByUserId-findUser: ', findUser);

    if (!findUser || !findUser.data) {
      return null;
    }

    const findSetting = await this.gameSettingModel.findOne(
      {
        user_id: findUser.data.id,
      },
      {
        _id: 1,
        user_id: 1,
        gameplay: 1,
        controls: 1,
        graphics: 1,
        sound: 1,
      },
    );

    return findSetting;
  }

  async findById(id: string): Promise<GameSettingDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    const findSetting = await this.gameSettingModel.findOne(
      {
        _id: id,
      },
      {
        _id: 1,
        user_id: 1,
        gameplay: 1,
        controls: 1,
        graphics: 1,
        sound: 1,
      },
    );

    return findSetting;
  }

  async findAll(): Promise<GameSettingDocument[]> {
    return await this.gameSettingModel.find({});
  }

  async getUserLang(userId: string): Promise<Language> {
    const setting = await this.gameSettingModel
      .findOne({ user_id: userId }, { 'gameplay.language': 1 })
      .lean();

    return (setting?.gameplay?.language as Language) ?? Language.ENGLISH;
  }

  async update(
    id: string,
    data: UpdateGameSettingDto,
  ): Promise<GameSettingDocument | null> {
    const findSetting = await this.findById(id);

    if (!findSetting) {
      return null;
    }

    const dotUpdate = toDotNotation(data);

    const updatedGameSettings = await this.gameSettingModel.findByIdAndUpdate(
      id,
      { $set: dotUpdate },
      { returnDocument: 'after' },
    );

    // console.log('updatedGameSettings: ', updatedGameSettings);

    return updatedGameSettings;
  }

  async delete(id: string): Promise<GameSettingDocument | null> {
    return await this.gameSettingModel.findByIdAndDelete(id);
  }
}
