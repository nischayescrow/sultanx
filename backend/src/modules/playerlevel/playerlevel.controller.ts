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
import { CreatePlayerlevelDto } from './dto/create-playerlevel.dto';
import { UpdatePlayerlevelDto } from './dto/update-playerlevel.dto';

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
}
