import {
  Controller,
  Get,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { GamemodeService } from './gamemode.service';

@Controller('gamemode')
export class GamemodeController {
  constructor(private readonly gamemodeService: GamemodeService) {}

  // <============== GameMode ==============>
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode(@Query('limit') limit: number, @Query('page') page: number) {
    return this.gamemodeService.findAll(limit, page);
  }
}
