import { CreateSeasonDto, UpdateSeasonDto } from './season.dto';
import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';

describe('Season DTOs', () => {
  const validPayload = {
    seasonId: 1,
    name: { en: 'Season 1', ar: 'الموسم 1' },
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-03-01'),
    timezone: 'Asia/Riyadh',
    weekDurationDays: 7,
    totalWeeks: 4,
    isActive: true,
  };

  it('CreateSeasonDto accepts a valid payload', async () => {
    const errors = await validateDto(CreateSeasonDto, validPayload);
    expect(errors).toHaveLength(0);
  });

  it('CreateSeasonDto rejects missing seasonId', async () => {
    const { seasonId: _, ...rest } = validPayload;
    const errors = await validateDto(CreateSeasonDto, rest);
    expect(hasErrorOn(errors, 'seasonId')).toBe(true);
  });

  it('CreateSeasonDto rejects missing name', async () => {
    const { name: _, ...rest } = validPayload;
    const errors = await validateDto(CreateSeasonDto, rest);
    expect(hasErrorOn(errors, 'name')).toBe(true);
  });

  it('UpdateSeasonDto accepts partial payload', async () => {
    const errors = await validateDto(UpdateSeasonDto, { isActive: false });
    expect(errors).toHaveLength(0);
  });
});
