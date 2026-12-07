import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PlayerRankStateService } from './player-rank-state.service';
import { SeasonRankResetService } from './season-rank-reset.service';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';

@Controller('player-rank-state')
export class PlayerRankStateController {
  constructor(
    private readonly playerRankStateService: PlayerRankStateService,
    private readonly seasonRankReset: SeasonRankResetService,
  ) {}

  /** Unity ladder widget for the authenticated player (current season). */
  @Get('user')
  @HttpCode(HttpStatus.OK)
  getUser(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.playerRankStateService.getMyClientView(req.user);
  }

  /**
   * PRG-04 season-end reveal (BF21, Rank #16): call at login; `data` is null
   * when there is nothing to show. Show it, then POST `season-reveal/ack`.
   */
  @Get('season-reveal')
  @HttpCode(HttpStatus.OK)
  async getSeasonReveal(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.seasonRankReset.getReveal(req.user) };
  }

  /** PRG-04 shown once: marks this season's reveal seen (idempotent). */
  @Post('season-reveal/ack')
  @HttpCode(HttpStatus.OK)
  ackSeasonReveal(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.seasonRankReset.ackReveal(req.user);
  }

  // TODO: remove it on production
  /** Test API: seed rank state for all existing users (idempotent). */
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seed() {
    return this.playerRankStateService.seedForAllUsers();
  }
}
