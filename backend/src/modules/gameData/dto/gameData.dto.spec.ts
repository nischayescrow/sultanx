import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateGameDataDto, UpdateGameDataDto } from './gameData.dto';
import { GameDataSource } from '../schemas/gameData.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('GameData DTOs (unit)', () => {
  const valid = {
    source: GameDataSource.STORE_SYSTEM,
    assetRefId: MONGO,
    quantity: 1,
    isConsumable: false,
    isTradable: true,
    isActive: true,
  };

  it('CreateGameDataDto accepts valid payload', async () => {
    const errors = await validateDto(CreateGameDataDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateGameDataDto rejects quantity < 1', async () => {
    const errors = await validateDto(CreateGameDataDto, {
      ...valid,
      quantity: 0,
    });
    expect(hasErrorOn(errors, 'quantity')).toBe(true);
  });

  it('CreateGameDataDto rejects invalid assetRefId', async () => {
    const errors = await validateDto(CreateGameDataDto, {
      ...valid,
      assetRefId: 'x',
    });
    expect(hasErrorOn(errors, 'assetRefId')).toBe(true);
  });

  it('CreateGameDataDto rejects invalid source', async () => {
    const errors = await validateDto(CreateGameDataDto, {
      ...valid,
      source: 99,
    });
    expect(hasErrorOn(errors, 'source')).toBe(true);
  });

  it('UpdateGameDataDto accepts partial', async () => {
    const errors = await validateDto(UpdateGameDataDto, { isActive: false });
    expect(errors).toHaveLength(0);
  });
});
