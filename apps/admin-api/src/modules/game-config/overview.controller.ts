import { Controller, Get, HttpCode, HttpStatus, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { GameConfigService } from './game-config.service';

/**
 * ADM-02 Overview · Live status. Every staff role lands here (`dashboard`
 * read); the game returns counts and switches only, with the caller's token.
 */
@RequirePermission('dashboard', 'read')
@Controller('admin/overview')
export class OverviewController {
  constructor(private readonly gameConfig: GameConfigService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  overview(@Req() req: Request) {
    return this.gameConfig.overview({
      authorization: req.headers.authorization,
      reason: null,
    });
  }

  /**
   * BF34a #1: live counts per mode + totals for the ADM-03c mode-off preview
   * and ADM-08b "Impact now". Only the Modes and Maintenance pages use it, so
   * it takes the live-ops read area (the game allows LIVE_OPS, DESIGN, VIEWER,
   * LEAD and ADMIN); counts only, no player data.
   */
  @RequirePermission('liveops', 'read')
  @Get('live')
  @HttpCode(HttpStatus.OK)
  live(@Req() req: Request) {
    return this.gameConfig.liveCounts({
      authorization: req.headers.authorization,
      reason: null,
    });
  }
}
