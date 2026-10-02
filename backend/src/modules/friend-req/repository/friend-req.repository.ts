import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  FriendReq,
  FriendReqDocument,
  FriendReqStatus,
} from '../schemas/friend-req.schema';
import {
  CreateFriendReqDto,
  UpdateFriendReqDto,
} from '../dto/create-friend-req.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class FriendReqRepository {
  constructor(
    @InjectModel(FriendReq.name)
    private friendReqModel: Model<FriendReqDocument>,
  ) {}

  /** Inserts a new friend-request document with default pending status. */
  async create(data: CreateFriendReqDto): Promise<FriendReqDocument> {
    const friendReq = new this.friendReqModel(data);
    return await friendReq.save();
  }

  /** Loads one request by Mongo id; throws when the row does not exist. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FriendReq>> {
    const query = this.friendReqModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Friend request do not fonud!', id);
      throw new NotFoundException('Friend request do not fonud!');
    }

    return findDoc;
  }

  /** Returns every request where the user appears as sender or receiver. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FriendReq>[]> {
    const query = this.friendReqModel.find({
      $or: [
        {
          senderId: userId,
        },
        {
          receiverId: userId,
        },
      ],
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Collects the other user's id for each accepted friendship involving `userId`. */
  async getAllFriend(
    userId: string,
    projection?: MongoProjection,
  ): Promise<string[]> {
    const query = this.friendReqModel.find({
      $or: [
        {
          senderId: userId,
        },
        {
          receiverId: userId,
        },
      ],
      status: FriendReqStatus.ACCEPTED,
    });

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    const data: string[] = findDocs.map((frn) => {
      if (String(frn.senderId) === userId) {
        return String(frn.receiverId);
      } else {
        return String(frn.senderId);
      }
    });

    return data;
  }

  /** Accepted friendships for this user. Pending requests do not count. */
  async countAcceptedFriends(userId: string): Promise<number> {
    return this.friendReqModel.countDocuments({
      status: FriendReqStatus.ACCEPTED,
      $or: [{ senderId: userId }, { receiverId: userId }],
    });
  }

  /** Pending requests this user has sent and not yet answered. */
  async getUserSentReqs(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FriendReq>[]> {
    const query = this.friendReqModel.find({
      senderId: userId,
      status: FriendReqStatus.PENDING,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Pending requests awaiting this user's accept or reject action. */
  async getUserReceivedReqs(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FriendReq>[]> {
    const query = this.friendReqModel.find({
      receiverId: userId,
      status: FriendReqStatus.PENDING,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Looks up the single relationship document between two users, if any. */
  async checkUsersRelation(
    user1: string,
    user2: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FriendReq> | null> {
    const query = this.friendReqModel.findOne({
      $or: [
        {
          senderId: user1,
          receiverId: user2,
        },
        {
          senderId: user2,
          receiverId: user1,
        },
      ],
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  /** Partial update by id without status guard (used for admin or generic updates). */
  async update(
    id: string,
    data: UpdateFriendReqDto,
  ): Promise<FriendReqDocument | null> {
    return await this.friendReqModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  /** Updates only while status is still pending to avoid race double-accepts. */
  async updateIfPending(
    id: string,
    data: UpdateFriendReqDto,
  ): Promise<FriendReqDocument | null> {
    return await this.friendReqModel.findOneAndUpdate(
      { _id: id, status: FriendReqStatus.PENDING },
      data,
      { returnDocument: 'after' },
    );
  }

  /** Hard-deletes a friend-request row by id. */
  async delete(id: string): Promise<FriendReqDocument | null> {
    return await this.friendReqModel.findByIdAndDelete(id);
  }

  /** Removes all requests where the user is sender or receiver (bulk account wipe). */
  async deleteByUserId(userId: string) {
    return await this.friendReqModel.deleteMany({
      $or: [
        {
          senderId: userId,
        },
        {
          receiverId: userId,
        },
      ],
    });
  }

  /** Deletes the accepted friendship edge between two user ids. */
  async removeFriend(user_id: string, friend_id: string) {
    await this.friendReqModel.deleteOne({
      $and: [
        {
          $or: [
            {
              senderId: user_id,
              receiverId: friend_id,
            },
            {
              senderId: friend_id,
              receiverId: user_id,
            },
          ],
        },
        { status: FriendReqStatus.ACCEPTED },
      ],
    });
  }
}
