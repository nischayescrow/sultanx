import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { LeaderboardSearchQueryDto } from './dto/searchQuery.dto';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardPeriod } from './schemas/leaderboard.schema';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('progression')
@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get('table')
  @HttpCode(HttpStatus.OK)
  getLeaderboardTable(
    @Req() req: Request,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('filter') filter: LeaderboardPeriod = LeaderboardPeriod.SEASON,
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
}

@RequirePermission('progression')
@Controller('admin/leaderboard')
export class AdminLeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.leaderboardService.findById(id.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.leaderboardService.findAll(limit, page, all === 'true');
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(@Query() query: LeaderboardSearchQueryDto) {
    if (!query.text && query.gameMode === undefined) {
      return this.leaderboardService.findAll(query.limit, query.page, false);
    }

    return this.leaderboardService.search(query);
  }
}
