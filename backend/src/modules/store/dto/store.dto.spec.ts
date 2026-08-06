import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateStoreDto, UpdateStoreDto } from './store.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('Store DTOs (unit)', () => {
  it('CreateStoreDto accepts valid payload', async () => {
    const errors = await validateDto(CreateStoreDto, {
      gameDataId: MONGO,
      rcPrice: 10,
      rgPrice: 0,
      isFree: false,
      discountPercent: 5,
      sortOrder: 1,
      isActive: true,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateStoreDto rejects invalid gameDataId', async () => {
    const errors = await validateDto(CreateStoreDto, {
      gameDataId: 'bad',
    });
    expect(hasErrorOn(errors, 'gameDataId')).toBe(true);
  });

  it('CreateStoreDto rejects negative price', async () => {
    const errors = await validateDto(CreateStoreDto, {
      gameDataId: MONGO,
      rcPrice: -1,
    });
    expect(hasErrorOn(errors, 'rcPrice')).toBe(true);
  });

  it('UpdateStoreDto accepts partial', async () => {
    const errors = await validateDto(UpdateStoreDto, { isActive: false });
    expect(errors).toHaveLength(0);
  });
});
