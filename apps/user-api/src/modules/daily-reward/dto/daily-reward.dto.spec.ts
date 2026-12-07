import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateDailyRewardDto,
  RewardDayDto,
} from './create-dailyReward.dto';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from './create-reward-progress.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('DailyReward DTOs (unit)', () => {
  it('CreateRewardProgressDto accepts valid payload', async () => {
    const errors = await validateDto(CreateRewardProgressDto, {
      userId: MONGO,
      claimStateMask: 1,
      bumperRewardClaimed: false,
      currentDay: 1,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateRewardProgressDto rejects currentDay > 7', async () => {
    const errors = await validateDto(CreateRewardProgressDto, {
      userId: MONGO,
      currentDay: 8,
    });
    expect(hasErrorOn(errors, 'currentDay')).toBe(true);
  });

  it('UpdateRewardProgressDto accepts partial', async () => {
    const errors = await validateDto(UpdateRewardProgressDto, {
      bumperRewardClaimed: true,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateDailyRewardDto requires 7 reward days', async () => {
    const errors = await validateDto(CreateDailyRewardDto, {
      startDate: new Date().toISOString(),
      endDate: new Date().toISOString(),
      displayName: 'Week 1',
      rewards: [{ date: new Date().toISOString() }],
    });
    expect(hasErrorOn(errors, 'rewards')).toBe(true);
  });

  it('RewardDayDto requires date', async () => {
    const errors = await validateDto(RewardDayDto, {});
    expect(hasErrorOn(errors, 'date')).toBe(true);
  });
});
