import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import {
  AdminCreateMatchHistoryDto,
  AdminUpdateMatchHistoryDto,
} from './dto/create-match-history.dto';
import { MatchHistoryService } from './match-history.service';

@Controller('admin/match-history')
export class MatchHistoryAdminController {
  constructor(private readonly matchHistoryService: MatchHistoryService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createMatchHistory(@Body() dto: AdminCreateMatchHistoryDto) {
    return this.matchHistoryService.createAdmin(dto);
  }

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

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateMatchHistory(
    @Param('id') id: string,
    @Body() dto: AdminUpdateMatchHistoryDto,
  ) {
    return this.matchHistoryService.updateByIdAdmin(id.trim(), dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeMatchHistory(@Param('id') id: string) {
    return this.matchHistoryService.deleteById(id.trim());
  }
}
