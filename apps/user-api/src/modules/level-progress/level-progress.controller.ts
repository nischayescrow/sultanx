import { Controller, Get, HttpCode, HttpStatus, Req } from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';

@Controller('level-progress')
export class LevelProgressController {
  constructor(private readonly levelProgressService: LevelProgressService) {}

  /** Latest level-up reward popup payload for Unity HUD. */
  @Get('user/popup')
  @HttpCode(HttpStatus.OK)
  recentPopUp(@Req() req: FastifyRequest) {
    return this.levelProgressService.getUserLevelPopUp(req.user);
  }

  // TODO: remove it on production
  /** Dev/test: re-run level-up check from current user XP. */
  @AdminOnly()
  @Get('test')
  @HttpCode(HttpStatus.OK)
  findById(@Req() req: FastifyRequest) {
    return this.levelProgressService.updatePlayerLevel(req.user);
  }
}
