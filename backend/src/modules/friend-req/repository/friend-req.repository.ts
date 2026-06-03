import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import {
  FriendReq,
  FriendReqDocument,
  FriendReqStatus,
} from '../schemas/friend-req.schema';
import { UpdateFriendReqDto } from '../dto/update-friend-req.dto';
import { CreateFriendReqDto } from '../dto/create-friend-req.dto';
import {
  GetUserReceivedReqs,
  GetUserSentReqRes,
} from '../types/friend-req.type';

@Injectable()
export class FriendReqRepository {
  constructor(
    @InjectModel(FriendReq.name)
    private friendReqModel: Model<FriendReqDocument>,
  ) {}

  async create(data: CreateFriendReqDto): Promise<FriendReqDocument> {
    const friendReq = new this.friendReqModel(data);
    return await friendReq.save();
  }

  async findById(id: string): Promise<FriendReqDocument | null> {
    return await this.friendReqModel.findById(id);
  }

  async findByUserId(user_id: string): Promise<FriendReqDocument[]> {
    const docs = await this.friendReqModel.find({
      $or: [
        {
          sender_id: user_id,
        },
        {
          receiver_id: user_id,
        },
      ],
    });

    return docs;
  }

  async getAllFriend(user_id: string): Promise<string[]> {
    const friends = await this.friendReqModel.find({
      $or: [
        {
          sender_id: user_id,
        },
        {
          receiver_id: user_id,
        },
      ],
      status: FriendReqStatus.ACCEPTED,
    });

    const data: string[] = friends.map((frn) => {
      if (String(frn.sender_id) === user_id) {
        return String(frn.receiver_id);
      } else {
        return String(frn.sender_id);
      }
    });

    return data;
  }

  async getUserSentReqs(user_id: string): Promise<GetUserSentReqRes[]> {
    const requests = await this.friendReqModel.find({
      sender_id: user_id,
      status: FriendReqStatus.PENDING,
    });

    const data: GetUserSentReqRes[] = requests.map((rq) => ({
      id: rq.id,
      receiver: String(rq.receiver_id),
      status: rq.status,
      createdAt: rq.createdAt,
      updatedAt: rq.updatedAt,
    }));

    return data;
  }

  async getUserReceivedReqs(user_id: string): Promise<GetUserReceivedReqs[]> {
    const requests = await this.friendReqModel.find({
      receiver_id: user_id,
      status: FriendReqStatus.PENDING,
    });

    const data: GetUserReceivedReqs[] = requests.map((rq) => ({
      id: rq.id,
      sender: String(rq.sender_id),
      status: rq.status,
      createdAt: rq.createdAt,
      updatedAt: rq.updatedAt,
    }));

    return data;
  }

  async update(
    id: string,
    data: UpdateFriendReqDto,
  ): Promise<FriendReqDocument | null> {
    return await this.friendReqModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  async delete(id: string): Promise<FriendReqDocument | null> {
    return await this.friendReqModel.findByIdAndDelete(id);
  }

  async removeFriend(user_id: string, friend_id: string) {
    const findReq = await this.friendReqModel.findOne({
      $and: [
        {
          $or: [
            {
              sender_id: user_id,
            },
            {
              receiver_id: user_id,
            },
          ],
        },
        {
          $or: [
            {
              sender_id: friend_id,
            },
            {
              receiver_id: friend_id,
            },
          ],
        },
        { status: FriendReqStatus.ACCEPTED },
      ],
    });

    if (!findReq) {
      throw new InternalServerErrorException(
        'User has friend but document do not found!',
      );
    }

    return await this.delete(findReq.id);
  }
}
