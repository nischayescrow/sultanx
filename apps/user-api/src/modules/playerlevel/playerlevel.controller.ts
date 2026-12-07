import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';

@Controller('playerlevel')
export class PlayerlevelController {
  constructor(private readonly playerlevelService: PlayerlevelService) {}
  /** The 50-level table: LXP curve, reward per level, level-up RC (M08). */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel() {
    return this.playerlevelService.findAllFromRedis();
  }

  // Not exposed to Unity — keep findById for internal/admin use only.
  // /** Single player-level catalog row by Mongo id. */
  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findOneLevel(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.playerlevelService.findById(id);
  // }
}
