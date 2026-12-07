import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateMatchHistoryDto,
  UpdateMatchHistoryDto,
} from './create-match-history.dto';
import { MatchStatus } from '../schemas/match-history.schema';
import { RoomType } from '@/modules/match-player-data/schemas/match-players-data.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('MatchHistory DTOs (unit)', () => {
  const valid = {
    room_id: 'room-1',
    game_mode: MONGO,
    started_at: new Date().toISOString(),
    room_type: RoomType.ONLINE_ROOM,
    isPrivateRoom: false,
    status: MatchStatus.CREATED,
  };

  it('CreateMatchHistoryDto accepts valid payload', async () => {
    const errors = await validateDto(CreateMatchHistoryDto, valid);
    expect(errors).toHaveLength(0);
  });

  it('CreateMatchHistoryDto rejects invalid game_mode', async () => {
    const errors = await validateDto(CreateMatchHistoryDto, {
      ...valid,
      game_mode: 'bad',
    });
    expect(hasErrorOn(errors, 'game_mode')).toBe(true);
  });

  it('CreateMatchHistoryDto rejects missing room_id', async () => {
    const { room_id: _, ...rest } = valid;
    const errors = await validateDto(CreateMatchHistoryDto, rest);
    expect(hasErrorOn(errors, 'room_id')).toBe(true);
  });

  it('UpdateMatchHistoryDto accepts partial', async () => {
    const errors = await validateDto(UpdateMatchHistoryDto, {
      status: MatchStatus.COMPLETED,
    });
    expect(errors).toHaveLength(0);
  });
});
