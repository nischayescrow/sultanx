import {
  CreateMissionProgressDto,
  MissionProgressItemDto,
  UpdateMissionProgressDto,
} from './mission-progress.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  MissionProgressStatus,
  MissionType,
} from '../../mission/types/mission.type';

describe('MissionProgress DTOs', () => {
  const validItem = {
    missionId: 101,
    type: MissionType.DAILY,
    count: 3,
    stateCount: 0,
    status: MissionProgressStatus.ACTIVE,
  };

  const validPayload = {
    userId: '507f1f77bcf86cd799439011',
    seasonId: 1,
    progress: [validItem],
  };

  it('MissionProgressItemDto accepts status enum', async () => {
    const errors = await validateDto(MissionProgressItemDto, validItem);
    expect(errors).toHaveLength(0);
  });

  it('MissionProgressItemDto rejects invalid status', async () => {
    const errors = await validateDto(MissionProgressItemDto, {
      ...validItem,
      status: 'PENDING',
    });
    expect(hasErrorOn(errors, 'status')).toBe(true);
  });

  it('CreateMissionProgressDto accepts a valid payload', async () => {
    const errors = await validateDto(CreateMissionProgressDto, validPayload);
    expect(errors).toHaveLength(0);
  });

  it('CreateMissionProgressDto rejects missing userId', async () => {
    const { userId: _, ...rest } = validPayload;
    const errors = await validateDto(CreateMissionProgressDto, rest);
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('UpdateMissionProgressDto accepts partial payload', async () => {
    const errors = await validateDto(UpdateMissionProgressDto, {
      progress: [{ ...validItem, status: MissionProgressStatus.COMPLETED }],
    });
    expect(errors).toHaveLength(0);
  });
});
