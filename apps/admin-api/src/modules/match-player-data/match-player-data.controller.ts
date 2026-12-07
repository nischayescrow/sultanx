import {
  Controller,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { SearchCustomRoomQueryDto } from './dto/search-custom-room.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllMatchPlayerData(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.matchPlayerDataService.findAll(limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findMatchPlayerDataById(@Param('id') id: string) {
    return this.matchPlayerDataService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchMatchPlayerData(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.matchPlayerDataService.findAll(limit, page);
    }

    return this.matchPlayerDataService.search(text.trim(), limit, page);
  }

  @Get('search-rooms')
  @HttpCode(HttpStatus.OK)
  searchCustomRooms(@Query() query: SearchCustomRoomQueryDto) {
    return this.matchPlayerDataService.searchCustomRooms({
      limit: query.limit,
      page: query.page,
      text: query.text,
      gameMode: query.gameMode,
      status: query.status,
      roomType: query.roomType,
      isPrivateRoom: query.isPrivateRoom,
      finished: query.finished,
      startDate: query.startDate ? new Date(query.startDate) : undefined,
      endDate: query.endDate ? new Date(query.endDate) : undefined,
    });
  }
}
