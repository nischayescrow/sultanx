import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  Req,
} from '@nestjs/common';
import { GameSettingService } from './game-setting.service';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { Types } from 'mongoose';
import type { Request } from 'express';

@Controller('game-setting')
export class GameSettingController {
  constructor(private readonly gameSettingService: GameSettingService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.gameSettingService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.gameSettingService.findByUserId(id.trim());
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateGameSettingDto: UpdateGameSettingDto,
  ) {
    return this.gameSettingService.updateById(id.trim(), updateGameSettingDto);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedSettings() {
    return this.gameSettingService.seedSettings();
  }
}
