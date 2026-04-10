import { Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardHistoryRepository } from './repository/reward-history.repository';
import { RewardProgressRepository } from './repository/reward-progress.repository copy';
import { DailyRewardDocument } from './schemas/daily-reward.schema';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';

@Injectable()
export class DailyRewardService {
  constructor(
    private readonly dailyRewardRepo: DailyRewardRepository,
    private readonly rewardHistoryRepo: RewardHistoryRepository,
    private readonly rewardProgressRepo: RewardProgressRepository,
  ) {}
}
