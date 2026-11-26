import { Controller, Get, HttpCode, HttpStatus, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { GameConfigService } from './game-config.service';

/**
 * ADM-50 Leaderboard settings, view-only (A4): config readers (`design`
 * read). Values come from the game's live board rules and rank ladder.
 */
@RequirePermission('design', 'read')
@Controller('admin/leaderboard-settings')
export class LeaderboardSettingsController {
  constructor(private readonly gameConfig: GameConfigService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  settings(@Req() req: Request) {
    return this.gameConfig.leaderboardSettings({
      authorization: req.headers.authorization,
      reason: null,
    });
  }
}
