import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import {
  FriendRequestRespondDto,
  FriendRequestSendDto,
  RoomInviteRespondDto,
  RoomInviteSendDto,
  UnderMaintenanceStatusDto,
} from './socket-events.dto';

const PLAYER_ID = '1234567890';

describe('Socket event DTOs (unit)', () => {
  it('FriendRequestSendDto accepts a valid receiver playerId', async () => {
    const errors = await validateDto(FriendRequestSendDto, {
      receiver_id: PLAYER_ID,
    });
    expect(errors).toHaveLength(0);
  });

  it('FriendRequestSendDto rejects invalid receiver playerId', async () => {
    const errors = await validateDto(FriendRequestSendDto, {
      receiver_id: '12345',
    });
    expect(hasErrorOn(errors, 'receiver_id')).toBe(true);
  });

  it('FriendRequestRespondDto requires requestId', async () => {
    const errors = await validateDto(FriendRequestRespondDto, {});
    expect(hasErrorOn(errors, 'requestId')).toBe(true);
  });

  it('RoomInviteSendDto accepts a valid payload', async () => {
    const errors = await validateDto(RoomInviteSendDto, {
      receiver_id: PLAYER_ID,
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: true,
    });
    expect(errors).toHaveLength(0);
  });

  it('RoomInviteSendDto rejects invalid room_id', async () => {
    const errors = await validateDto(RoomInviteSendDto, {
      receiver_id: PLAYER_ID,
      room_id: '482',
      mode_type: 1,
      max_players: 5,
      has_password: false,
    });
    expect(hasErrorOn(errors, 'room_id')).toBe(true);
  });

  it('RoomInviteRespondDto requires invite_id and accepted', async () => {
    const errors = await validateDto(RoomInviteRespondDto, {});
    expect(hasErrorOn(errors, 'invite_id')).toBe(true);
    expect(hasErrorOn(errors, 'accepted')).toBe(true);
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
