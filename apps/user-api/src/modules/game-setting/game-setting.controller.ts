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
import { AdminOnly } from '@/common/decorators/admin-only.decorator';

@Controller('game-setting')
export class GameSettingController {
  constructor(private readonly gameSettingService: GameSettingService) {}

  /** Returns the authenticated user's game settings. */
  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Req() req: FastifyRequest) {
    return this.gameSettingService.findByUserId(req.user);
  }

  /** Updates the authenticated user's settings document (`:id` must belong to them). */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateGameSettingDto: UpdateGameSettingDto,
  ) {
    return this.gameSettingService.updateById(
      id,
      req.user,
      updateGameSettingDto,
    );
  }

  // TODO: remove it on production
  /** Dev/admin helper to seed settings for all users. */
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedSettings() {
    return this.gameSettingService.seedSettings();
  }
}
