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
import { GetLeaderboardTableQueryDto } from './dto/get-leaderboard-table.query.dto';
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  /** Ranked table for a game mode and period (global or friends-only scope). */
  @Get('table')
  @HttpCode(HttpStatus.OK)
  getLeaderboardTable(
    @Req() req: FastifyRequest,
    @Query() query: GetLeaderboardTableQueryDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.leaderboardService.getLeaderboard(
      query.gameMode,
      query.period,
      req.user,
      query.global !== false,
    );
  }

  // TODO: remove it on production
  /** Dev-only: rebuild leaderboard docs and sample RankXP for all users. */
  @AdminOnly()
  @Get('seed')
  async seedLeaderBoard() {
    return await this.leaderboardService.seedLeaderboard();
  }

  // TODO: remove it on production (or lock behind AdminGuard if kept as cron hook)
  /** Cron/admin hook to zero daily, weekly, or season RankXP counters. */
  @AdminOnly()
  @Get('reset')
  async resetLeaderBoard(@Query('period') period: LeaderboardPeriod) {
    return await this.leaderboardService.resetAllLeaderboards(Number(period));
  }
}
