import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardPeriod } from './schemas/leaderboard.schema';
import type { FastifyRequest } from 'fastify';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get('table')
  @HttpCode(HttpStatus.OK)
  getLeaderboardTable(
    @Req() req: FastifyRequest,
    @Query('limit') limit: number = 50,
    @Query('page') page: number = 1,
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
      req.user,
    );
  }

  @Get('seed')
  async seedLeaderBoard() {
    return await this.leaderboardService.seedLeaderboard();
  }

  @Get('reset')
  async resetLeaderBoard(@Query('period') period: LeaderboardPeriod) {
    return await this.leaderboardService.resetAllLeaderboards(period);
  }
}
