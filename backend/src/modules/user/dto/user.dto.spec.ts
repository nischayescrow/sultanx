import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { UpdateUserByClientDto } from './updateUserByClient.dto';

describe('User DTOs (unit)', () => {
  describe('UpdateUserByClientDto', () => {
    it('accepts empty partial update', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {});
      expect(errors).toHaveLength(0);
    });

    it('accepts valid profile fields (no liveStatus on DTO)', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {
        firstName: 'Drift',
        lastName: 'Racer',
        tutorialProgress: 2,
        fcmToken: 'token',
        picture: 'https://example.com/p.png',
      });
      expect(errors).toHaveLength(0);
      expect('liveStatus' in new UpdateUserByClientDto()).toBe(false);
    });

    it('rejects non-string firstName', async () => {
      const errors = await validateDto(UpdateUserByClientDto, {
        firstName: 123 as unknown as string,
      });
      expect(hasErrorOn(errors, 'firstName')).toBe(true);
    });
  });
});
