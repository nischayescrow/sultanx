import {
  ClaimMissionRewardDto,
  CompleteMissionDto,
  CreateMissionProgressTransactionDto,
} from './mission-progress-transaction.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { MissionProgressStatus } from '../../mission/types/mission.type';

describe('MissionProgressTransaction DTOs', () => {
  const validCreate = {
    userId: '507f1f77bcf86cd799439011',
    seasonId: 1,
    missionId: 101,
    missionProgressId: '507f1f77bcf86cd799439012',
    rewardId: '507f1f77bcf86cd799439013',
    status: MissionProgressStatus.COMPLETED,
  };

  it('CreateMissionProgressTransactionDto accepts a valid payload', async () => {
    const errors = await validateDto(
      CreateMissionProgressTransactionDto,
      validCreate,
    );
    expect(errors).toHaveLength(0);
  });

  it('CreateMissionProgressTransactionDto rejects missing missionId', async () => {
    const { missionId: _, ...rest } = validCreate;
    const errors = await validateDto(
      CreateMissionProgressTransactionDto,
      rest,
    );
    expect(hasErrorOn(errors, 'missionId')).toBe(true);
  });

  it('CompleteMissionDto accepts a valid payload', async () => {
    const errors = await validateDto(CompleteMissionDto, {
      userId: validCreate.userId,
      seasonId: 1,
      missionId: 101,
    });
    expect(errors).toHaveLength(0);
  });

  it('ClaimMissionRewardDto rejects missing userId', async () => {
    const errors = await validateDto(ClaimMissionRewardDto, {
      seasonId: 1,
      missionId: 101,
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });
});
