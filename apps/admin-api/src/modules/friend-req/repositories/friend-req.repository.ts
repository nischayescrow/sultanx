import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { FriendReq, FriendReqDocument } from '../schemas/friend-req.schema';

@Injectable()
export class FriendReqRepository {
  constructor(
    @InjectModel(FriendReq.name)
    private readonly friendReqModel: Model<FriendReqDocument>,
  ) {}

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const oid = new Types.ObjectId(userId);
    const result = await this.friendReqModel.deleteMany({
      $or: [{ senderId: oid }, { receiverId: oid }],
    });
    return result.deletedCount ?? 0;
  }
}
