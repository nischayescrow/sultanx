import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateGameDataTrxnDto,
  UpdateGameDataTrxnDto,
} from './game-data-transaction.dto';
import { GameDataSource } from '@/modules/gameData/schemas/gameData.schema';
import {
  AssetType,
  CurrencyType,
  AssetRarity,
} from '@/modules/assetData/schemas/assetData.schema';
import { GameDataTrxnType } from '../schemas/game-data-transaction.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('GameDataTrxn DTOs (unit)', () => {
  const valid = {
    userId: MONGO,
    source: GameDataSource.REWARD_SYSTEM,
    assetName: { en: 'Coins', ar: 'عملات' },
    assetType: AssetType.CURRENCY,
    currencyType: CurrencyType.COIN,
    assetId: 1,
    quantity: 100,
    transactionType: GameDataTrxnType.CREDIT,
    rarity: AssetRarity.COMMON,
  };

  it('CreateGameDataTrxnDto accepts valid payload', async () => {
    const errors = await validateDto(CreateGameDataTrxnDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateGameDataTrxnDto rejects missing assetName.en', async () => {
    const errors = await validateDto(CreateGameDataTrxnDto, {
      ...valid,
      assetName: { ar: 'x' },
    });
    expect(errors.length).toBeGreaterThan(0);
  });

  it('CreateGameDataTrxnDto rejects quantity < 1', async () => {
    const errors = await validateDto(CreateGameDataTrxnDto, {
      ...valid,
      quantity: 0,
    });
    expect(hasErrorOn(errors, 'quantity')).toBe(true);
  });

  it('UpdateGameDataTrxnDto accepts partial', async () => {
    const errors = await validateDto(UpdateGameDataTrxnDto, { quantity: 2 });
    expect(errors).toHaveLength(0);
  });
});
