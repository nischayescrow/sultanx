import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { GamemodeService } from './gamemode.service';
import type { FastifyRequest } from 'fastify';

@Controller('gamemode')
export class GamemodeController {
  constructor(private readonly gamemodeService: GamemodeService) {}

  /** Lists all active game modes in the user's language for match selection UI. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  async findAllGameMode(@Req() req: FastifyRequest) {
    return await this.gamemodeService.findAll(false, req.user);
  }
}
