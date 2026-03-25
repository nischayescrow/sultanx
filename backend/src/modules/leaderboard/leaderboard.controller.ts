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
  BadRequestException,
} from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import { CreateLeaderboardDto } from './dto/create-leaderboard.dto';
import { UpdateLeaderboardDto } from './dto/update-leaderboard.dto';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.leaderboardService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(
    @Param('id') id: string,
    @Query('scope') scope: number,
    @Query('game_mode') game_mode?: string,
  ) {
    if (scope > 0 && (game_mode === undefined || game_mode.length <= 0)) {
      throw new BadRequestException('Game mode required!');
    } else if (scope === 0 && game_mode !== undefined) {
      throw new BadRequestException('Global scope do not require game mode!');
    }

    return this.leaderboardService.findByUserId(id.trim(), scope, game_mode);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createLeaderboardDto: CreateLeaderboardDto) {
    return this.leaderboardService.create(createLeaderboardDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateLeaderboardDto: UpdateLeaderboardDto,
  ) {
    return this.leaderboardService.updateById(id.trim(), updateLeaderboardDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.leaderboardService.deleteById(id.trim());
  }

  @Get('table')
  @HttpCode(HttpStatus.OK)
  getLeaderboardTable(
    @Query('scope') scope: number,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('mode') mode?: string,
  ) {
    return this.leaderboardService.getLeaderboard(scope, limit, page, mode);
  }
}
