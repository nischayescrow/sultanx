import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { ListRoomsDto } from './custom-room.dto';

describe('Custom room DTOs (unit)', () => {
  it.each(['all', 'drift_duel', 'elimination', 'drift_club'])(
    'ListRoomsDto accepts mode=%s (ROOM-01 tabs)',
    async (mode) => {
      expect(await validateDto(ListRoomsDto, { mode })).toHaveLength(0);
    },
  );

  it.each(['royal_chase', 'dhc_mini', 'dhc_long', 'training', 'ALL'])(
    'ListRoomsDto rejects mode=%s (Locked tabs, not a room mode)',
    async (mode) => {
      const errors = await validateDto(ListRoomsDto, { mode });
      expect(hasErrorOn(errors, 'mode')).toBe(true);
    },
  );

  it('ListRoomsDto rejects a missing mode', async () => {
    const errors = await validateDto(ListRoomsDto, {});
    expect(hasErrorOn(errors, 'mode')).toBe(true);
  });
});
