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

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.gameSettingService.findById(id);
  // }

  /** Returns the authenticated user's game settings. */
  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Req() req: FastifyRequest) {
    return this.gameSettingService.findByUserId(req.user);
  }

  /** Updates settings for the document identified by `:id`. */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateGameSettingDto: UpdateGameSettingDto,
  ) {
    return this.gameSettingService.updateById(id, updateGameSettingDto);
  }

  /** Dev/admin helper to seed settings for all users. */
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedSettings() {
    return this.gameSettingService.seedSettings();
  }
}
