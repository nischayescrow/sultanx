import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateLeaderboardDto } from './dto/create-leaderboard.dto';
import { UpdateLeaderboardDto } from './dto/update-leaderboard.dto';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { UserService } from '../user/user.service';
import {
  Leaderboard,
  LeaderboardDocument,
  LeaderboardScope,
} from './schemas/leaderboard.schema';
import { isObjectIdOrHexString } from 'mongoose';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    private readonly userService: UserService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid id!');
      }

      const findLeaderboard = await this.leaderboardRepo.findById(id);

      // console.log('findById', findLeaderboard);

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      const data: Partial<LeaderboardDocument> & { id: string } = {
        id: findLeaderboard.id,
        user_id: findLeaderboard.user_id,
        scope: findLeaderboard.scope,
        game_mode: findLeaderboard.game_mode,
        totalDriftScore: findLeaderboard.totalDriftScore,
        totalXp: findLeaderboard.totalXp,
        matchesPlayed: findLeaderboard.matchesPlayed,
        wins: findLeaderboard.wins,
        leaderboardScore: findLeaderboard.leaderboardScore,
        createdAt: findLeaderboard.createdAt,
        updatedAt: findLeaderboard.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string, scope: number, game_mode?: string) {
    try {
      if (!isObjectIdOrHexString(user_id)) {
        throw new BadRequestException('Invalid user id!');
      }

      if (game_mode !== undefined && !isObjectIdOrHexString(game_mode)) {
        throw new BadRequestException('Invalid user game mode!');
      }

      const findUser = await this.userService.findById(user_id);

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        findUser.data.id,
        scope,
        game_mode,
      );

      // console.log('findById', findLeaderboard);

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      const data: Partial<LeaderboardDocument> & { id: string } = {
        id: findLeaderboard.id,
        user_id: findLeaderboard.user_id,
        scope: findLeaderboard.scope,
        game_mode: findLeaderboard.game_mode,
        totalDriftScore: findLeaderboard.totalDriftScore,
        totalXp: findLeaderboard.totalXp,
        matchesPlayed: findLeaderboard.matchesPlayed,
        wins: findLeaderboard.wins,
        leaderboardScore: findLeaderboard.leaderboardScore,
        createdAt: findLeaderboard.createdAt,
        updatedAt: findLeaderboard.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createLeaderboardDto: CreateLeaderboardDto) {
    try {
      const isObjectId = isObjectIdOrHexString(createLeaderboardDto.user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user user_id!');
      }

      const findUser = await this.userService.findById(
        createLeaderboardDto.user_id,
      );

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      if (
        createLeaderboardDto.scope !== LeaderboardScope.GLOBAL &&
        createLeaderboardDto.game_mode === undefined
      ) {
        throw new BadRequestException('Game mode is required!');
      }

      if (
        createLeaderboardDto.scope === LeaderboardScope.GLOBAL &&
        createLeaderboardDto.game_mode !== undefined
      ) {
        throw new BadRequestException('Global scope do not require game mode!');
      }

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        createLeaderboardDto.user_id,
        createLeaderboardDto.scope,
        createLeaderboardDto.game_mode,
      );

      console.log('findLeaderboard: ', findLeaderboard);

      if (findLeaderboard) {
        throw new BadRequestException(
          'User already have Leaderboard with given scope or game mode!',
        );
      }

      await this.leaderboardRepo.create(createLeaderboardDto);

      return {
        message: 'Leaderboard created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateLeaderboardDto: UpdateLeaderboardDto) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid leaderboard id!');
      }

      await this.leaderboardRepo.update(id, updateLeaderboardDto);

      return {
        status: true,
        message: 'Leaderboard updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid id!');
      }

      await this.findById(id);

      // console.log('UpdateId: ', id);

      await this.leaderboardRepo.delete(id);

      return {
        message: 'Leaderboard deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserRank(user_id: string, scope: number, game_mode?: string) {
    try {
      if (!isObjectIdOrHexString(user_id)) {
        throw new BadRequestException('Invalid user id!');
      }

      if (game_mode !== undefined && !isObjectIdOrHexString(game_mode)) {
        throw new BadRequestException('Invalid user game mode!');
      }

      const findUser = await this.userService.findById(user_id);

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        findUser.data.id,
        scope,
        game_mode,
      );

      // console.log('findById', findLeaderboard);

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      const data: Partial<LeaderboardDocument> & { id: string } = {
        id: findLeaderboard.id,
        user_id: findLeaderboard.user_id,
        scope: findLeaderboard.scope,
        game_mode: findLeaderboard.game_mode,
        totalDriftScore: findLeaderboard.totalDriftScore,
        totalXp: findLeaderboard.totalXp,
        matchesPlayed: findLeaderboard.matchesPlayed,
        wins: findLeaderboard.wins,
        leaderboardScore: findLeaderboard.leaderboardScore,
        createdAt: findLeaderboard.createdAt,
        updatedAt: findLeaderboard.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
