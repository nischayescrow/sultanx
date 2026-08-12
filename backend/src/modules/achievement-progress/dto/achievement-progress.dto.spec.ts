import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './achievement-progress.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('AchievementProgress DTOs (unit)', () => {
  const valid = {
    userId: MONGO,
  };

  it('CreateAchmtProgressDto accepts valid payload', async () => {
    const errors = await validateDto(CreateAchmtProgressDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateAchmtProgressDto requires userId', async () => {
    const errors = await validateDto(CreateAchmtProgressDto, {});
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('CreateAchmtProgressDto rejects invalid userId', async () => {
    const errors = await validateDto(CreateAchmtProgressDto, {
      userId: 'x',
    });
    expect(hasErrorOn(errors, 'userId')).toBe(true);
  });

  it('UpdateAchmtProgressDto accepts partial', async () => {
    const errors = await validateDto(UpdateAchmtProgressDto, {
      tasks: { WIN_DUELS: { value: 1 } },
    });
    expect(errors).toHaveLength(0);
  });
});
