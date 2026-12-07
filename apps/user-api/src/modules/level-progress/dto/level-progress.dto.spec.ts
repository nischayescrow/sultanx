import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './level-progress.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('LevelProgress DTOs (unit)', () => {
  const valid = {
    userId: MONGO,
    prevLevel: 1,
    currentLevel: 2,
    changedAt: new Date().toISOString(),
    gameDataTrnxId: '507f1f77bcf86cd799439012',
  };

  it('CreateLevelProgressDto accepts valid payload', async () => {
    const errors = await validateDto(CreateLevelProgressDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateLevelProgressDto rejects invalid userId', async () => {
    const errors = await validateDto(CreateLevelProgressDto, {
      ...valid,
      userId: 'bad',
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('UpdateLevelProgressDto accepts partial', async () => {
    const errors = await validateDto(UpdateLevelProgressDto, {
      currentLevel: 3,
    });
    expect(errors).toHaveLength(0);
  });
});
