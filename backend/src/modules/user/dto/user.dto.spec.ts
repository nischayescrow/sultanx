import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { UpdateUserByClientDto } from './updateUserByClient.dto';
import { UserLiveStatus } from '../schemas/user.schema';

describe('User DTOs (unit)', () => {
  describe('UpdateUserByClientDto', () => {
    it('accepts empty partial update', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {});
      expect(errors).toHaveLength(0);
    });

    it('accepts valid fields', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {
        firstName: 'Drift',
        lastName: 'Racer',
        avatarId: 1,
        liveStatus: UserLiveStatus.ONLINE,
        tutorialProgress: 2,
        fcmToken: 'token',
        picture: 'https://example.com/p.png',
      });
      expect(errors).toHaveLength(0);
    });

    it('rejects invalid liveStatus', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {
        liveStatus: 99,
      });
      expect(hasErrorOn(errors, 'liveStatus')).toBe(true);
    });

    it('rejects non-string firstName', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {
        firstName: 123 as unknown as string,
      });
      expect(hasErrorOn(errors, 'firstName')).toBe(true);
    });
  });
});
