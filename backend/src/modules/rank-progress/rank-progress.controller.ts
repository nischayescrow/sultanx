import { Controller } from '@nestjs/common';
import { RankProgressService } from './rank-progress.service';

@Controller('rank-progress')
export class RankProgressController {
  constructor(private readonly rankProgressService: RankProgressService) {}
}
