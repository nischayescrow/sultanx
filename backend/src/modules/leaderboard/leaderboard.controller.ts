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
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import { CreateLeaderboardDto } from './dto/create-leaderboard.dto';
import { UpdateLeaderboardDto } from './dto/update-leaderboard.dto';
import {
  LeaderboardPeriod,
  LeaderboardScope,
  LeaderboardTimeFilters,
} from './schemas/leaderboard.schema';
import { isObjectIdOrHexString } from 'mongoose';
import type { Request } from 'express';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get('table')
  @HttpCode(HttpStatus.OK)
  getLeaderboardTable(
    @Req() req: Request,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('filter') filter: LeaderboardPeriod = LeaderboardPeriod.ALL_TIME,
    @Query('mode') mode?: string,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.leaderboardService.getLeaderboard(
      mode ?? null,
      filter,
      limit,
      page,
      req.user.id,
    );
  }
}
