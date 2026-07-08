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
  Req,
} from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import type { Request } from 'express';

@Controller('playerlevel')
export class PlayerlevelController {
  constructor(private readonly playerlevelService: PlayerlevelService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Req() req: Request) {
    return this.playerlevelService.findAllFromRedis(req.user);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneLevel(@Param('id') id: string) {
    return this.playerlevelService.findById(id);
  }

  // @Get('seed')
  // @HttpCode(HttpStatus.OK)
  // seedUserLevel() {
  //   return this.playerlevelService.seedUserLevel();
  // }
}
