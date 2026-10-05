import { CreateMissionDto, UpdateMissionDto } from './mission.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from '../types/mission.type';

describe('Mission DTOs', () => {
  const validPayload = {
    missionId: 101,
    seasonId: 1,
    type: MissionType.DAILY,
    day: 1,
    taskType: MissionTaskType.SR1,
    mode: MissionMode.DRIFT_CLUB,
    matchType: MissionMatchType.CUMULATIVE,
    target: 10,
    missionText: { en: 'Play 10 minutes', ar: 'العب 10 دقائق' },
    rewardId: '507f1f77bcf86cd799439011',
    difficulty: MissionDifficulty.EASY,
    isActive: true,
  };

  it('CreateMissionDto accepts a valid payload', async () => {
    const errors = await validateDto(CreateMissionDto, validPayload);
    expect(errors).toHaveLength(0);
  });

  it('CreateMissionDto rejects invalid MissionType', async () => {
    const errors = await validateDto(CreateMissionDto, {
      ...validPayload,
      type: 'MONTHLY',
    });
    expect(hasErrorOn(errors, 'type')).toBe(true);
  });

  it('CreateMissionDto rejects missing rewardId', async () => {
    const { rewardId: _, ...rest } = validPayload;
    const errors = await validateDto(CreateMissionDto, rest);
    expect(hasErrorOn(errors, 'rewardId')).toBe(true);
  });

  it('UpdateMissionDto accepts partial payload', async () => {
    const errors = await validateDto(UpdateMissionDto, { target: 20 });
    expect(errors).toHaveLength(0);
  });
});
