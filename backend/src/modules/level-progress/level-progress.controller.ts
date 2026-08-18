import { Controller, Get, HttpCode, HttpStatus, Req } from '@nestjs/common';
import { LevelProgressService } from './level-progress.service';
import type { FastifyRequest } from 'fastify';

@Controller('level-progress')
export class LevelProgressController {
  constructor(private readonly levelProgressService: LevelProgressService) {}

  @Get('user/popup')
  @HttpCode(HttpStatus.OK)
  recentPopUp(@Req() req: FastifyRequest) {
    return this.levelProgressService.getUserLevelPopUp(req.user);
  }

  @Get('test')
  @HttpCode(HttpStatus.OK)
  findById(@Req() req: FastifyRequest) {
    return this.levelProgressService.updatePlayerLevel(req.user);
  }
}
