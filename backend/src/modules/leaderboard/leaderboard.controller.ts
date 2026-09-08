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
import { Public } from '@/common/decorators/public.decorator';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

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

  @Public()
  @Get('seed')
  async seedLeaderBoard() {
    return await this.leaderboardService.seedLeaderboard();
  }

  @Get('reset')
  async resetLeaderBoard(@Query('period') period: LeaderboardPeriod) {
    return await this.leaderboardService.resetAllLeaderboards(Number(period));
  }
}
