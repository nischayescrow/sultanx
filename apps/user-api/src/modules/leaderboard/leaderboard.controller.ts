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
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { LadderBoardService } from './ladder-board.service';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(
    private readonly leaderboardService: LeaderboardService,
    private readonly ladderBoards: LadderBoardService,
  ) {}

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

    // M14: GDD boards (Seasonal / Friends / stat boards) when `board` is set.
    if (query.board) {
      return this.ladderBoards.getBoard(req.user, {
        board: query.board,
        stat: query.stat,
        scope: query.scope,
        search: query.search,
      });
    }

    return this.leaderboardService.getLeaderboard(
      query.gameMode ?? '',
      query.period,
      req.user,
      query.global !== false,
    );
  }

  /** ADM-50 Leaderboard settings, view-only (M26): config readers. */
  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('admin/settings')
  @HttpCode(HttpStatus.OK)
  adminSettings() {
    return this.ladderBoards.adminSettings();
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
