import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateGameOpenLogDto, UpdateGameOpenLogDto } from './create-game-open.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('GameOpen DTOs (unit)', () => {
  it('CreateGameOpenLogDto accepts valid payload', async () => {
    const errors = await validateDto(CreateGameOpenLogDto, {
      user_id: MONGO,
      lastOpenedAt: new Date().toISOString(),
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateGameOpenLogDto rejects invalid user_id', async () => {
    const errors = await validateDto(CreateGameOpenLogDto, {
      user_id: 'bad',
      lastOpenedAt: new Date().toISOString(),
    });
    expect(hasErrorOn(errors, 'user_id')).toBe(true);
  });

  it('CreateGameOpenLogDto rejects missing lastOpenedAt', async () => {
    const errors = await validateDto(CreateGameOpenLogDto, {
      user_id: MONGO,
    });
    expect(hasErrorOn(errors, 'lastOpenedAt')).toBe(true);
  });

  it('UpdateGameOpenLogDto accepts partial', async () => {
    const errors = await validateDto(UpdateGameOpenLogDto, {
      lastOpenedAt: new Date().toISOString(),
    });
    expect(errors).toHaveLength(0);
  });
});
