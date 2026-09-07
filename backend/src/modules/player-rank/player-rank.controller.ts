import { Controller } from '@nestjs/common';
import { PlayerRankService } from './player-rank.service';

@Controller('player-rank')
export class PlayerRankController {
  constructor(private readonly playerRankService: PlayerRankService) {}
}
