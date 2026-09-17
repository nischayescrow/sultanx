import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { GameOpenService } from './game-open.service';
import { CreateGameOpenLogDto } from './dto/create-game-open.dto';
import type { FastifyRequest } from 'fastify';

@Controller('game-open')
export class GameOpenController {
  constructor(private readonly gameOpenService: GameOpenService) {}

  /** Client heartbeat when the game is opened (attributes to authenticated user). */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createGameOpenLogDto: CreateGameOpenLogDto,
    @Req() req: FastifyRequest,
  ) {
    return this.gameOpenService.create({
      ...createGameOpenLogDto,
      user_id: req.user,
    });
  }
}
