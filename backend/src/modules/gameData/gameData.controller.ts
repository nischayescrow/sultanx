import { Controller, Get, HttpCode, HttpStatus, Param } from '@nestjs/common';
import { GameDataService } from './gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Controller('game-data')
export class GameDataController {
  constructor(private readonly gameDataService: GameDataService) {}

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id') id: string) {
  //   return this.gameDataService.findById(id.trim());
  // }

  // @Get('getAsset/:id')
  // @HttpCode(HttpStatus.OK)
  // getGameAndAssetData(@Param('id') id: string) {
  //   return this.gameDataService.getGameAndAssetData(
  //     id.trim(),
  //     Language.ENGLISH,
  //   );
  // }

  // @Get('getFullAsset/:id')
  // @HttpCode(HttpStatus.OK)
  // getGameAndAssetFullDoc(@Param('id') id: string) {
  //   return this.gameDataService.getGameAndAssetFullDoc(id.trim());
  // }
}
