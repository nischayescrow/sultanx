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
import { GlobalLeaderboardDoc } from './types/leaderboard.type';
import { GamemodeService } from '../gamemode/gamemode.service';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly leaderboardRepo: LeaderboardRepository,
    private readonly userService: UserService,
    private readonly gameModeService: GamemodeService,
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
        true,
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
        message: 'Leaderboard Record created successfully',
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
        message: 'Leaderboard Record updated successfully',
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
        message: 'Leaderboard Record deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getLeaderboard(
    scope: number,
    limit: number,
    page: number,
    mode?: string,
  ) {
    if (![0, 1].includes(scope)) {
      throw new BadRequestException('Scope musr be from [0, 1]');
    }

    let leaderBoard: {
      data: LeaderboardDocument[];
      total: number;
    } = {
      data: [],
      total: 0,
    };

    if (scope === 0) {
      if (mode !== undefined) {
        throw new BadRequestException('Game mode is not required!');
      }

      leaderBoard = await this.leaderboardRepo.getLeaderboard(
        scope,
        limit,
        page,
      );
    } else if (scope === 1) {
      if (mode === undefined) {
        throw new BadRequestException('Game mode is required!');
      } else if (!isObjectIdOrHexString(mode)) {
        throw new BadRequestException('invalid game mode id!');
      } else if (mode !== undefined) {
        await this.gameModeService.findById(mode);
      }
      leaderBoard = await this.leaderboardRepo.getLeaderboard(
        scope,
        limit,
        page,
        mode,
      );
    }

    if (!leaderBoard || leaderBoard.data.length <= 0) {
      throw new NotFoundException('Leaderboard has no records!');
    }

    if (leaderBoard && leaderBoard.data.length > 0) {
      const data: GlobalLeaderboardDoc[] = await Promise.all(
        leaderBoard.data.map(async (doc, inx) => {
          const findUser = await this.userService.findById(
            String(doc.user_id),
            true,
          );

          if (!findUser || !findUser.data) {
            throw new BadRequestException('User do not found!');
          }

          return {
            id: doc.id,
            rank: (page - 1) * limit + inx + 1,
            user_id: doc.user_id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            email: findUser.data.email,
            picture: findUser.data.picture,
            avatar_id: findUser.data.avatar_id,
            totalDriftScore: doc.totalDriftScore,
            totalXp: doc.totalXp,
            matchesPlayed: doc.matchesPlayed,
            wins: doc.wins,
            leaderboardScore: doc.leaderboardScore,
          };
        }),
      );

      return {
        total: leaderBoard.total,
        data,
        limit,
        page,
      };
    }
  }
}
