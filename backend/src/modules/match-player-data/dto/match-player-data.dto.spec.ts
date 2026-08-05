import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './create-match-player-data.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('MatchPlayerData DTOs (unit)', () => {
  const valid = {
    match_id: MONGO,
    is_master: true,
    position: 1,
    finished: true,
    finish_time_ms: 12000,
    xp: 10,
    coins: 5,
    drift_score: 100,
    top_speed: 200,
    nitro_usage: 1,
    crashes: 0,
  };

  it('CreateMatchPlayerDataDto accepts valid payload', async () => {
    const errors = await validateDto(CreateMatchPlayerDataDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateMatchPlayerDataDto rejects negative xp', async () => {
    const errors = await validateDto(CreateMatchPlayerDataDto, {
      ...valid,
      xp: -1,
    });
    expect(hasErrorOn(errors, 'xp')).toBe(true);
  });

  it('CreateMatchPlayerDataDto rejects invalid match_id', async () => {
    const errors = await validateDto(CreateMatchPlayerDataDto, {
      ...valid,
      match_id: 'x',
    });
    expect(hasErrorOn(errors, 'match_id')).toBe(true);
  });

  it('UpdateMatchPlayerDataDto accepts partial', async () => {
    const errors = await validateDto(UpdateMatchPlayerDataDto, {
      position: 2,
    });
    expect(errors).toHaveLength(0);
  });
});
