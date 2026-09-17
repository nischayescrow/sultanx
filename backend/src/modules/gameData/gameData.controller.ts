import { Controller } from '@nestjs/common';
import { GameDataService } from './gameData.service';

@Controller('game-data')
export class GameDataController {
  constructor(private readonly gameDataService: GameDataService) {}
}
