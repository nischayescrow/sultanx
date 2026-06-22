import { Controller } from '@nestjs/common';
import { GameDataService } from './gameData.service';

@Controller('reward')
export class GameDataController {
  constructor(private readonly gameDataService: GameDataService) {}
}
