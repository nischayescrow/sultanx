import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreatePlayerlevelDto } from './dto/create-playerlevel.dto';
import { UpdatePlayerlevelDto } from './dto/update-playerlevel.dto';
import { PlayerLevelRepository } from './playerlevel.repository';
import {
  PlayerLevelDocument,
  PlayerLevelStatus,
} from './schemas/playerLevel.schema';

@Injectable()
export class PlayerlevelService {
  constructor(private readonly playerLevelRepo: PlayerLevelRepository) {}

  async findById(id: string, all: boolean = false) {
    try {
      const findPlayerLevel = await this.playerLevelRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: Partial<PlayerLevelDocument> & { id: string } = {
        id: findPlayerLevel.id,
        level: findPlayerLevel.level,
        xpToLevel: findPlayerLevel.xpToLevel,
        displayName: findPlayerLevel.displayName,
        status: findPlayerLevel.status,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findPlayerLevels = await this.playerLevelRepo.findAll(limit, page);

      let data: Partial<PlayerLevelDocument> & { id: string }[] = [];

      if (
        findPlayerLevels &&
        findPlayerLevels.data &&
        findPlayerLevels.data.length > 0
      ) {
        data = findPlayerLevels.data.map((lvl) => ({
          id: lvl.id,
          level: lvl.level,
          xpToLevel: lvl.xpToLevel,
          displayName: lvl.displayName,
          status: lvl.status,
        }));

        return {
          data,
          total: findPlayerLevels.total,
          page,
          limit,
        };
      } else {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
