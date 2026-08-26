import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateMatchPlayerDataDto } from './create-match-player-data.dto';
import { SavePlayerMatchDataDto } from './save-player-match-data.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('MatchPlayerData DTOs (unit)', () => {
  const createValid = {
    match_id: MONGO,
    position: 1,
    finish_time_ms: 12000,
    xp: 10,
    coins: 5,
    drift_score: 100,
    top_speed: 200,
  };

  it('CreateMatchPlayerDataDto accepts valid payload', async () => {
    const errors = await validateDto(CreateMatchPlayerDataDto, createValid);
    expect(errors).toHaveLength(0);
  });

  it('CreateMatchPlayerDataDto rejects negative xp', async () => {
    const errors = await validateDto(CreateMatchPlayerDataDto, {
      ...createValid,
      xp: -1,
    });
    expect(hasErrorOn(errors, 'xp')).toBe(true);
  });

  it('CreateMatchPlayerDataDto rejects invalid match_id', async () => {
    const errors = await validateDto(CreateMatchPlayerDataDto, {
      ...createValid,
      match_id: 'x',
    });
    expect(hasErrorOn(errors, 'match_id')).toBe(true);
  });

  it('SavePlayerMatchDataDto accepts settle payload with renamed fields', async () => {
    const errors = await validateDto(SavePlayerMatchDataDto, {
      match_id: MONGO,
      position: 1,
      finish_time: 120,
      peak_drift_speed: 180,
      drift_score: 100,
      xp: 10,
      coins: 5,
    });
    expect(errors).toHaveLength(0);
  });

  it('SavePlayerMatchDataDto accepts match_id only', async () => {
    const errors = await validateDto(SavePlayerMatchDataDto, {
      match_id: MONGO,
    });
    expect(errors).toHaveLength(0);
  });
});
