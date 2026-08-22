import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PlayerRankStateService } from './player-rank-state.service';

@Controller('player-rank-state')
export class PlayerRankStateController {
  constructor(
    private readonly playerRankStateService: PlayerRankStateService,
  ) {}

  @Get('user')
  @HttpCode(HttpStatus.OK)
  getUser(@Req() req: FastifyRequest, @Query('playerId') playerId?: string) {
    if (!req.user) throw new UnauthorizedException();
    // if (playerId) {
    //   return this.playerRankStateService.getClientViewByPlayerId(playerId);
    // }
    return this.playerRankStateService.getMyClientView(req.user);
  }
}
