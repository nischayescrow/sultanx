import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { GameOpenService } from './game-open.service';
import { CreateGameOpenLogDto } from './dto/create-game-open.dto';

@Controller('game-open')
export class GameOpenController {
  constructor(private readonly gameOpenService: GameOpenService) {}
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createGameOpenLogDto: CreateGameOpenLogDto) {
    return this.gameOpenService.create(createGameOpenLogDto);
  }
}
