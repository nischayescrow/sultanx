import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  CreateRecentPlayerDto,
  UpdateRecentPlayerDto,
} from './create-recent-player.dto';
import { RecentActivityType } from '../schemas/recent-player.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('RecentPlayer DTOs (unit)', () => {
  it('CreateRecentPlayerDto accepts valid payload', async () => {
    const errors = await validateDto(CreateRecentPlayerDto, {
      userId: MONGO,
      recentPlayerId: '507f1f77bcf86cd799439012',
      recentActivity: RecentActivityType.MATCH,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateRecentPlayerDto rejects invalid recentPlayerId', async () => {
    const errors = await validateDto(CreateRecentPlayerDto, {
      recentPlayerId: 'x',
      recentActivity: RecentActivityType.MATCH,
    });
    expect(hasErrorOn(errors, 'recentPlayerId')).toBe(true);
  });

  it('UpdateRecentPlayerDto accepts partial', async () => {
    const errors = await validateDto(UpdateRecentPlayerDto, {
      recentActivity: RecentActivityType.CHAT,
    });
    expect(errors).toHaveLength(0);
  });
});
