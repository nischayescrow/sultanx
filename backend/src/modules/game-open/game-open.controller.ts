import {
  Controller,
  Post,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { GameOpenService } from './game-open.service';
import type { FastifyRequest } from 'fastify';

@Controller('game-open')
export class GameOpenController {
  constructor(private readonly gameOpenService: GameOpenService) {}

  /**
   * Client heartbeat when the game is opened.
   * No body — user from token; lastOpenedAt = server receive time.
   */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: FastifyRequest) {
    return this.gameOpenService.create(req.user);
  }
}
