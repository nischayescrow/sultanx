import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
  getUser(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.playerRankStateService.getMyClientView(req.user);
  }
}
