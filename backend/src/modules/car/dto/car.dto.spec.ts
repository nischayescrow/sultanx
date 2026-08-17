import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateCarDto, UpdateCarDto } from './create-car.dto';
import { CarStatus } from '../schemas/car.schema';

describe('Car DTOs (unit)', () => {
  const valid = {
    name: 'Test Car',
    assetId: 10,
    status: CarStatus.ACTIVE,
  };

  it('CreateCarDto accepts valid payload', async () => {
    const errors = await validateDto(CreateCarDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateCarDto accepts defaultDecalPlacement', async () => {
    const errors = await validateDto(CreateCarDto, {
      ...valid,
      defaultDecalPlacement: [
        {
          decalAssetId: 456,
          location: 2,
          radius: 0.5,
          angle: 15,
        },
      ],
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateCarDto rejects missing name', async () => {
    const { name: _, ...rest } = valid;
    const errors = await validateDto(CreateCarDto, rest);
    expect(hasErrorOn(errors, 'name')).toBe(true);
  });

  it('UpdateCarDto accepts partial', async () => {
    const errors = await validateDto(UpdateCarDto, { assetId: 250 });
    expect(errors).toHaveLength(0);
  });

  it('UpdateCarDto accepts defaultDecalPlacement', async () => {
    const errors = await validateDto(UpdateCarDto, {
      defaultDecalPlacement: [],
    });
    expect(errors).toHaveLength(0);
  });
});
