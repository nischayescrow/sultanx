import { Injectable } from '@nestjs/common';
import { CustomeRoomRepository } from './repository/custom-room.repository';
import { MatchStatus } from '../match-history/schemas/match-history.schema';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import { SearchQueryDto } from './dto/searchQuery.dto';

@Injectable()
export class CustomRoomService {
  constructor(private readonly customRoomRepo: CustomeRoomRepository) {}

  async search(query: SearchQueryDto) {
    try {
      const rooms = await this.customRoomRepo.search(
        query.limit,
        query.page,
        query.text,
        query.gameMode,
        query.status,
        query.roomType,
        query.isPrivateRoom,
        query.finished,
        query.startDate ? new Date(query.startDate) : undefined,
        query.endDate ? new Date(query.endDate) : undefined,
      );

      return {
        data: rooms.data,
        total: rooms.total,
        page: query.page,
        limit: query.limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
