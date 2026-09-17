import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Public } from '@/common/decorators/public.decorator';
import { PlayerRankStateService } from './player-rank-state.service';

@Controller('player-rank-state')
export class PlayerRankStateController {
  constructor(
    private readonly playerRankStateService: PlayerRankStateService,
  ) {}

  /** Unity ladder widget for the authenticated player (current season). */
  @Get('user')
  @HttpCode(HttpStatus.OK)
  getUser(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.playerRankStateService.getMyClientView(req.user);
  }

  // TODO: remove it on production
  /** Test API: seed rank state for all existing users (idempotent). */
  @Public()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seed() {
    return this.playerRankStateService.seedForAllUsers();
  }
}
