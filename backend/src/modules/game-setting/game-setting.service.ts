import { Injectable, NotFoundException } from '@nestjs/common';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { Types } from 'mongoose';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameSettingDocument,
} from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';

@Injectable()
export class GameSettingService {
  constructor(
    private readonly gameSettingRepo: GameSettingRepository,
    private readonly userService: UserService,
  ) {}

  async findById(id: string) {
    try {
      const findSetting = await this.gameSettingRepo.findById(id);

      // console.log('findById', findSetting);

      if (!findSetting) {
        throw new NotFoundException('Game Setting do not found!');
      }

      const data: Partial<GameSettingDocument> & { id: string } = {
        id: findSetting.id,
        user_id: findSetting.user_id,
        gameplay: findSetting.gameplay,
        controls: findSetting.controls,
        graphics: findSetting.graphics,
        sound: findSetting.sound,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string) {
    try {
      const findUser = await this.userService.findById(String(user_id));

      console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findSetting = await this.gameSettingRepo.findByUserId(user_id);

      console.log('findByUserId', findSetting);

      if (!findSetting) {
        // throw new NotFoundException('Game Setting do not found!');
        await this.gameSettingRepo.create(String(user_id), DefaultGameSetting);

        return await this.findByUserId(user_id);
      }

      const data: Partial<GameSettingDocument> & { id: string } = {
        id: findSetting.id,
        user_id: findSetting.user_id,
        gameplay: findSetting.gameplay,
        controls: findSetting.controls,
        graphics: findSetting.graphics,
        sound: findSetting.sound,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(id: string, createGameSettingDto: CreateGameSettingDto) {
    try {
      const findSetting = await this.gameSettingRepo.findByUserId(id);

      if (!findSetting) {
        await this.gameSettingRepo.create(id, createGameSettingDto);

        return {
          message: 'Game Setting created successfully',
        };
      } else {
        this.updateById(findSetting.id, createGameSettingDto);

        return {
          status: true,
          message: 'Game Setting updated successfully',
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateGameSettingDto: UpdateGameSettingDto) {
    try {
      const findSetting = await this.findById(id);

      if (!findSetting) {
        throw new NotFoundException('Game Setting do not found!');
      }

      await this.gameSettingRepo.update(id, updateGameSettingDto);

      return {
        status: true,
        message: 'Game Setting updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findSetting = await this.findById(id);

      if (!findSetting) {
        throw new NotFoundException('Game Setting do not found!');
      }

      // console.log('UpdateId: ', id);

      await this.gameSettingRepo.delete(id);

      return {
        message: 'Game Setting deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
