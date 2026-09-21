import { Controller, Get, HttpCode, HttpStatus, Req } from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import type { FastifyRequest } from 'fastify';

@Controller('playerlevel')
export class PlayerlevelController {
  constructor(private readonly playerlevelService: PlayerlevelService) {}
  /** Full level ladder with XP thresholds and rewards (localized, cached). */

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Req() req: FastifyRequest) {
    return this.playerlevelService.findAllFromRedis(req.user);
  }

  // Not exposed to Unity — keep findById for internal/admin use only.
  // /** Single player-level catalog row by Mongo id. */
  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findOneLevel(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.playerlevelService.findById(id);
  // }
}
