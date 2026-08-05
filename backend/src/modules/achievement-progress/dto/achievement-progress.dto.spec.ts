import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './achievement-progress.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('AchievementProgress DTOs (unit)', () => {
  const valid = {
    userId: MONGO,
    achievementId: '507f1f77bcf86cd799439012',
    progress: 50,
  };

  it('CreateAchmtProgressDto accepts valid payload', async () => {
    const errors = await validateDto(CreateAchmtProgressDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateAchmtProgressDto rejects invalid achievementId', async () => {
    const errors = await validateDto(CreateAchmtProgressDto, {
      ...valid,
      achievementId: 'x',
    });
    expect(hasErrorOn(errors, 'achievementId')).toBe(true);
  });

  it('CreateAchmtProgressDto requires userId', async () => {
    const { userId: _, ...rest } = valid;
    const errors = await validateDto(CreateAchmtProgressDto, rest);
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('UpdateAchmtProgressDto accepts partial', async () => {
    const errors = await validateDto(UpdateAchmtProgressDto, { progress: 100 });
    expect(errors).toHaveLength(0);
  });
});
