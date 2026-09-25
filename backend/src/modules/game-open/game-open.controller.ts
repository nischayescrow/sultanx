import {
  Body,
  Controller,
  Post,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { GameOpenService } from './game-open.service';
import { CreateGameOpenDto } from './dto/create-game-open.dto';
import type { FastifyRequest } from 'fastify';

@Controller('game-open')
export class GameOpenController {
  constructor(private readonly gameOpenService: GameOpenService) {}

  /**
   * Client heartbeat when the game is opened.
   * Optional body fields are accepted then ignored — user from token;
   * lastOpenedAt = server receive time.
   */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Req() req: FastifyRequest,
    @Body() _body: CreateGameOpenDto,
  ) {
    return this.gameOpenService.create(req.user);
  }
}
