import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  FriendRequestRespondDto,
  FriendRequestSendDto,
  UnderMaintenanceStatusDto,
} from './socket-events.dto';

const MONGO = '507f1f77bcf86cd799439011';

describe('Socket event DTOs (unit)', () => {
  it('FriendRequestSendDto accepts valid ids', async () => {
    const errors = await validateDto(FriendRequestSendDto, {
      sender_id: MONGO,
      receiver_id: '507f1f77bcf86cd799439012',
    });
    expect(errors).toHaveLength(0);
  });

  it('FriendRequestSendDto rejects bad ids', async () => {
    const errors = await validateDto(FriendRequestSendDto, {
      sender_id: 'x',
      receiver_id: MONGO,
    });
    expect(hasErrorOn(errors, 'sender_id')).toBe(true);
  });

  it('FriendRequestRespondDto requires requestId', async () => {
    const errors = await validateDto(FriendRequestRespondDto, {});
    expect(hasErrorOn(errors, 'requestId')).toBe(true);
  });

  it('UnderMaintenanceStatusDto requires number-string version', async () => {
    const ok = await validateDto(UnderMaintenanceStatusDto, {
      version: '1',
    });
    expect(ok).toHaveLength(0);

    const bad = await validateDto(UnderMaintenanceStatusDto, {
      version: 'v1',
    });
    expect(hasErrorOn(bad, 'version')).toBe(true);
  });
});
