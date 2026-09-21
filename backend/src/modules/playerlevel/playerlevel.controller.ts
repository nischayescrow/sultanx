import {
  Controller,
  Get,
  Param,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('playerlevel')
export class PlayerlevelController {
  constructor(private readonly playerlevelService: PlayerlevelService) {}

  /** Full level ladder with XP thresholds and rewards (localized, cached). */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Req() req: FastifyRequest) {
    return this.playerlevelService.findAllFromRedis(req.user);
  }

  /** Single player-level catalog row by Mongo id. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneLevel(@Param('id', ParseMongoIdPipe) id: string) {
    return this.playerlevelService.findById(id);
  }
}
