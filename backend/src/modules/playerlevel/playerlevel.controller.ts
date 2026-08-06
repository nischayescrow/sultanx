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

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Req() req: FastifyRequest) {
    return this.playerlevelService.findAllFromRedis(req.user);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneLevel(@Param('id', ParseMongoIdPipe) id: string) {
    return this.playerlevelService.findById(id);
  }
}
