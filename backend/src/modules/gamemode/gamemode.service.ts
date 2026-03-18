import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameModeRepository } from './gamemode.repository';
import { GameModeProj } from './types/gamemode.type';
import { GameModeStatus } from './schemas/gameMode.schema';

@Injectable()
export class GamemodeService {
  constructor(private readonly gameModeRepo: GameModeRepository) {}

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findGameModes = await this.gameModeRepo.findAll(limit, page);

      console.log('findGameModes', findGameModes);

      if (!findGameModes || findGameModes.total <= 0) {
        throw new NotFoundException('Game mode do not found!');
      } else {
        const data = findGameModes.modes.map((md) => {
          return {
            id: md.id,
            name: md.name,
            identity: md.identity,
            purpose: md.purpose,
            map: md.map,
            players: md.players,
            status: md.status,
            createdAt: md.createdAt,
            updatedAt: md.updatedAt,
          };
        });

        return {
          data,
          total: findGameModes.total,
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
