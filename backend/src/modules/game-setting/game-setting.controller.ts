import {
  Controller,
  Get,
  Body,
  Patch,
  Param,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import { GameSettingService } from './game-setting.service';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import type { FastifyRequest } from 'fastify';

@Controller('game-setting')
export class GameSettingController {
  constructor(private readonly gameSettingService: GameSettingService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.gameSettingService.findById(id);
  }

  @Get('user/:playerId')
  @HttpCode(HttpStatus.OK)
  findByUserId(
    @Param('playerId') playerId: string,
    @Req() req: FastifyRequest,
  ) {
    return this.gameSettingService.findByUserId(req.user);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateGameSettingDto: UpdateGameSettingDto,
  ) {
    return this.gameSettingService.updateById(id, updateGameSettingDto);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedSettings() {
    return this.gameSettingService.seedSettings();
  }
}
