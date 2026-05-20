import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';

@Controller('playerlevel')
export class PlayerlevelController {
  constructor(private readonly playerlevelService: PlayerlevelService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Query('limit') limit: number, @Query('page') page: number) {
    return this.playerlevelService.findAll(limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneLevel(@Param('id') id: string, @Query('all') all: boolean) {
    return this.playerlevelService.findById(id, all);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedUserLevel() {
    return this.playerlevelService.seedUserLevel();
  }
}
