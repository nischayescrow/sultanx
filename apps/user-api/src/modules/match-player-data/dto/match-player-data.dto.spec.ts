import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateMatchPlayerDataDto } from './create-match-player-data.dto';
import { SavePlayerMatchDataDto } from './save-player-match-data.dto';
import {
  PlayerBoardDataDto,
  ValidatePlayersBoardDataDto,
} from './save-player-baord-data.dto';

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

  it('SavePlayerMatchDataDto accepts merged settle + lobby players payload', async () => {
    const errors = await validateDto(SavePlayerMatchDataDto, {
      match_id: MONGO,
      position: 1,
      finish_time: 120,
      peak_drift_speed: 180,
      drift_score: 100,
      xp: 10,
      coins: 5,
      players: [
        {
          player_name: 'You',
          playerId: '1000000001',
          drift_score: 100,
          peak_drift_speed: 120,
          longest_drift_time: 9.5,
          equipped_avatar: 3,
          equipped_avatarFrame: 12,
        },
      ],
    });
    expect(errors).toHaveLength(0);
  });

  it('SavePlayerMatchDataDto accepts empty players array (ignored at settle)', async () => {
    const errors = await validateDto(SavePlayerMatchDataDto, {
      match_id: MONGO,
      players: [],
    });
    expect(errors).toHaveLength(0);
  });

  it('ValidatePlayersBoardDataDto accepts valid wrapper payload', async () => {
    const errors = await validateDto(ValidatePlayersBoardDataDto, {
      match_id: MONGO,
      players: [
        {
          player_name: 'You',
          playerId: '1000000001',
          drift_score: 100,
          peak_drift_speed: 120,
          longest_drift_time: 9.5,
          equipped_avatar: 1,
          equipped_avatarFrame: 2,
        },
      ],
    });
    expect(errors).toHaveLength(0);
  });

  it('ValidatePlayersBoardDataDto rejects empty players array', async () => {
    const errors = await validateDto(ValidatePlayersBoardDataDto, {
      match_id: MONGO,
      players: [],
    });
    expect(hasErrorOn(errors, 'players')).toBe(true);
  });

  it('ValidatePlayersBoardDataDto rejects invalid match_id', async () => {
    const errors = await validateDto(ValidatePlayersBoardDataDto, {
      match_id: 'bad',
      players: [
        {
          player_name: 'You',
          playerId: 'AI',
          drift_score: 100,
          peak_drift_speed: 120,
          longest_drift_time: 9.5,
          equipped_avatar: 0,
          equipped_avatarFrame: 0,
        },
      ],
    });
    expect(hasErrorOn(errors, 'match_id')).toBe(true);
  });

  it('PlayerBoardDataDto rejects negative drift_score', async () => {
    const errors = await validateDto(PlayerBoardDataDto, {
      player_name: 'You',
      playerId: '1000000001',
      drift_score: -1,
      peak_drift_speed: 120,
      longest_drift_time: 9.5,
      equipped_avatar: 0,
      equipped_avatarFrame: 0,
    });
    expect(hasErrorOn(errors, 'drift_score')).toBe(true);
  });

  it('PlayerBoardDataDto rejects missing playerId', async () => {
    const errors = await validateDto(PlayerBoardDataDto, {
      player_name: 'You',
      drift_score: 100,
      peak_drift_speed: 120,
      longest_drift_time: 9.5,
      equipped_avatar: 0,
      equipped_avatarFrame: 0,
    });
    expect(hasErrorOn(errors, 'playerId')).toBe(true);
  });
});
