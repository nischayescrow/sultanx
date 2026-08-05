import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateCarDto, UpdateCarDto } from './create-car.dto';
import { CarStatus } from '../schemas/car.schema';

describe('Car DTOs (unit)', () => {
  const valid = {
    name: 'Test Car',
    topSpeed: 200,
    breaking: 50,
    fuel: 80,
    unlockedAtLevel: 1,
    assetId: 10,
    status: CarStatus.ACTIVE,
  };

  it('CreateCarDto accepts valid payload', async () => {
    const errors = await validateDto(CreateCarDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateCarDto rejects missing name', async () => {
    const { name: _, ...rest } = valid;
    const errors = await validateDto(CreateCarDto, rest);
    expect(hasErrorOn(errors, 'name')).toBe(true);
  });

  it('UpdateCarDto accepts partial', async () => {
    const errors = await validateDto(UpdateCarDto, { topSpeed: 250 });
    expect(errors).toHaveLength(0);
  });
});
