import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpStatus,
  HttpCode,
  Query,
  ParseIntPipe,
} from '@nestjs/common';
import { CustomRoomService } from './custom-room.service';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import { MatchStatus } from '../match-history/schemas/match-history.schema';
import { SearchQueryDto } from './dto/searchQuery.dto';

@Controller('admin/custom-room')
export class CustomRoomController {
  constructor(private readonly customRoomService: CustomRoomService) {}

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(@Query() query: SearchQueryDto) {
    return this.customRoomService.search(query);
  }
}
