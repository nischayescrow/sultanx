import {
  Controller,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { MatchHistoryService } from './match-history.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/match-history')
export class MatchHistoryController {
  constructor(private readonly matchHistoryService: MatchHistoryService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllMatchHistories(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.matchHistoryService.findAll(limit, page, all === 'true');
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findMatchHistoryById(@Param('id') id: string) {
    return this.matchHistoryService.findById(id.trim());
  }

  @Get('room/:id')
  @HttpCode(HttpStatus.OK)
  findMatchHistoryByRoomId(@Param('id') id: string) {
    return this.matchHistoryService.findByRoomId(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchMatchHistories(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.matchHistoryService.findAll(limit, page, false);
    }

    return this.matchHistoryService.search(text.trim(), limit, page);
  }
}
