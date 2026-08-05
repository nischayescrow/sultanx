import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from './create-rank-progress.dto';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('RankProgress DTOs (unit)', () => {
  const valid = {
    userId: MONGO,
    prevRank: PlayerRankNo.SALIK,
    currentRank: PlayerRankNo.SAQR,
    gameDataTrnxId: '507f1f77bcf86cd799439012',
    changedAt: new Date().toISOString(),
  };

  it('CreateRankProgressDto accepts valid payload', async () => {
    const errors = await validateDto(CreateRankProgressDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateRankProgressDto rejects invalid rank', async () => {
    const errors = await validateDto(CreateRankProgressDto, {
      ...valid,
      prevRank: 99,
    });
    expect(hasErrorOn(errors, 'prevRank')).toBe(true);
  });

  it('CreateRankProgressDto rejects missing gameDataTrnxId', async () => {
    const { gameDataTrnxId: _, ...rest } = valid;
    const errors = await validateDto(CreateRankProgressDto, rest);
    expect(hasErrorOn(errors, 'gameDataTrnxId')).toBe(true);
  });

  it('UpdateRankProgressDto accepts partial', async () => {
    const errors = await validateDto(UpdateRankProgressDto, {
      currentRank: PlayerRankNo.AMEER,
    });
    expect(errors).toHaveLength(0);
  });
});
