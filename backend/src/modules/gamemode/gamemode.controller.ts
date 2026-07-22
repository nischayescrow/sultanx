import {
  Controller,
  Get,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { GamemodeService } from './gamemode.service';
import type { FastifyRequest } from 'fastify';

@Controller('gamemode')
export class GamemodeController {
  constructor(private readonly gamemodeService: GamemodeService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  async findAllGameMode(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Req() req: FastifyRequest,
  ) {
    return await this.gamemodeService.findAll(limit, page, false, req.user);
  }
}
