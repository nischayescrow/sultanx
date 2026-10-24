import {
  Controller,
  Get,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import { RequirePermission } from '@/common/access/access.decorators';

/**
 * Legacy level catalog (`playerlevels`), read only. The 50-level reward table
 * is the DriftGame `level_rewards` key (M08), edited on ADM-49 through the
 * game config API; the create/update/delete routes are retired.
 */
@RequirePermission('progression')
@Controller('admin/playerlevel')
export class PlayerlevelController {
  constructor(private readonly playerlevelService: PlayerlevelService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Query('limit') limit: number, @Query('page') page: number) {
    return this.playerlevelService.findAll(limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneLevel(@Param('id') id: string) {
    return this.playerlevelService.findById(id);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.playerlevelService.findAll(limit, page);
    }

    return this.playerlevelService.search(text, limit, page);
  }
}
