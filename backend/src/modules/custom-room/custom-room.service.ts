import { Injectable } from '@nestjs/common';
import { MatchPlayerDataRepository } from '../match-player-data/repositories/match-player-data.repository';
import { CustomeRoomRepository } from './repository/custom-room.repository';
import { CustomRoomDocType } from './types/custome-room.type';

@Injectable()
export class CustomRoomService {
  constructor(private readonly customRoomRepo: CustomeRoomRepository) {}

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const rooms = await this.customRoomRepo.findAll(limit, page);

      console.log('rooms: ', rooms);

      return { data: rooms };



      // return {
      //   data,
      //   total: findPlayerRank.total,
      //   page,
      //   limit,
      // };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
