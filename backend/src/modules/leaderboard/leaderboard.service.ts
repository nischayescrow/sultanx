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
        rank: findLeaderboard.rank,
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

  async findByUserId(user_id: string, scope: number) {
    try {
      const isObjectId = isObjectIdOrHexString(user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user user_id!');
      }

      const findUser = await this.userService.findById(user_id);

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        findUser.data.id,
        scope,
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
        rank: findLeaderboard.rank,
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

      const findLeaderboard = await this.leaderboardRepo.findByUserId(
        createLeaderboardDto.user_id,
        createLeaderboardDto.scope,
      );

      if (findLeaderboard) {
        throw new BadRequestException('User already have Leaderboard!');
      }

      if (
        createLeaderboardDto.scope === LeaderboardScope.MODE &&
        createLeaderboardDto.game_mode === undefined
      ) {
        throw new BadRequestException(
          'Leaderboard with scope mode game_mode is required!',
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
        throw new BadRequestException('Invalid user id!');
      }

      const findLeaderboard = await this.findById(id);

      if (!findLeaderboard || !findLeaderboard.data) {
        throw new NotFoundException('Leaderboard do not found!');
      }

      await this.leaderboardRepo.update(id, {
        user_id: findLeaderboard.data.user_id,
        scope: findLeaderboard.data.scope,
        game_mode: findLeaderboard.data.game_mode,
        totalDriftScore: findLeaderboard.data.totalDriftScore,
        totalXp: findLeaderboard.data.totalXp,
        matchesPlayed: findLeaderboard.data.matchesPlayed,
        wins: findLeaderboard.data.wins,
        leaderboardScore: findLeaderboard.data.leaderboardScore,
        rank: findLeaderboard.data.rank,
      });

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

      const findLeaderboard = await this.findById(id);

      if (!findLeaderboard) {
        throw new NotFoundException('Leaderboard do not found!');
      }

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
}
