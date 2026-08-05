import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { CreateFriendReqDto, UpdateFriendReqDto } from './create-friend-req.dto';
import { FriendReqStatus } from '../schemas/friend-req.schema';

const MONGO = '507f1f77bcf86cd799439011';

describe('FriendReq DTOs (unit)', () => {
  it('CreateFriendReqDto accepts valid payload', async () => {
    const errors = await validateDto(CreateFriendReqDto, {
      senderId: MONGO,
      receiverId: '507f1f77bcf86cd799439012',
      status: FriendReqStatus.PENDING,
    });
    expect(errors).toHaveLength(0);
  });

  it('CreateFriendReqDto rejects invalid senderId', async () => {
    const errors = await validateDto(CreateFriendReqDto, {
      senderId: 'not-an-id',
      receiverId: MONGO,
    });
    expect(hasErrorOn(errors, 'senderId')).toBe(true);
  });

  it('CreateFriendReqDto rejects missing receiverId', async () => {
    const errors = await validateDto(CreateFriendReqDto, {
      senderId: MONGO,
    });
    expect(hasErrorOn(errors, 'receiverId')).toBe(true);
  });

  it('UpdateFriendReqDto accepts partial', async () => {
    const errors = await validateDto(UpdateFriendReqDto, {
      status: FriendReqStatus.ACCEPTED,
    });
    expect(errors).toHaveLength(0);
  });
});
