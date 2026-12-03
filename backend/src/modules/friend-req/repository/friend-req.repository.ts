import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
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

  // ── M10 (Friend System rules) ──────────────────────────────────────────

  /** Rows whose 30-day window has not passed (rows without `expiresAt` never expire). */
  private live(now: Date) {
    return { expiresAt: { $not: { $lte: now } } };
  }

  /** New pending request with its R8 expiry. */
  async createPending(
    senderId: string,
    receiverId: string,
    expiresAt: Date,
  ): Promise<FriendReqDocument> {
    return await this.friendReqModel.create({
      senderId: new Types.ObjectId(senderId),
      receiverId: new Types.ObjectId(receiverId),
      status: FriendReqStatus.PENDING,
      expiresAt,
    });
  }

  /**
   * QA-FR B3: removes this sender's expired pending row to this receiver (the
   * TTL sweep runs about once a minute). Returns how many rows went.
   */
  async deleteExpiredPending(
    senderId: string,
    receiverId: string,
    now: Date,
  ): Promise<number> {
    const res = await this.friendReqModel.deleteMany({
      senderId: new Types.ObjectId(senderId),
      receiverId: new Types.ObjectId(receiverId),
      status: FriendReqStatus.PENDING,
      expiresAt: { $lte: now },
    });
    return res.deletedCount ?? 0;
  }

  /**
   * Friends #8 (Ashish 2026-12-03): once two Captains are friends, every other
   * pending / rejected row between them goes (either direction, `keepId` stays).
   */
  async deleteOpenBetween(
    a: string,
    b: string,
    keepId: string,
  ): Promise<number> {
    const ia = new Types.ObjectId(a);
    const ib = new Types.ObjectId(b);
    const res = await this.friendReqModel.deleteMany({
      _id: { $ne: new Types.ObjectId(keepId) },
      $or: [
        { senderId: ia, receiverId: ib },
        { senderId: ib, receiverId: ia },
      ],
      status: { $in: [FriendReqStatus.PENDING, FriendReqStatus.REJECTED] },
    });
    return res.deletedCount ?? 0;
  }

  /** Every live row between two players, either direction, any status. */
  async findBetween(
    a: string,
    b: string,
    now: Date,
  ): Promise<MongoEntity<FriendReq>[]> {
    const ia = new Types.ObjectId(a);
    const ib = new Types.ObjectId(b);
    return this.friendReqModel
      .find({
        $or: [
          { senderId: ia, receiverId: ib },
          { senderId: ib, receiverId: ia },
        ],
        ...this.live(now),
      })
      .lean();
  }

  /** Live rows between `userId` and any of `otherIds` (relation badges on lists). */
  async findRelations(
    userId: string,
    otherIds: string[],
    now: Date,
  ): Promise<MongoEntity<FriendReq>[]> {
    if (otherIds.length === 0) return [];
    const me = new Types.ObjectId(userId);
    const others = otherIds.map((id) => new Types.ObjectId(id));
    return this.friendReqModel
      .find({
        $or: [
          { senderId: me, receiverId: { $in: others } },
          { receiverId: me, senderId: { $in: others } },
        ],
        ...this.live(now),
      })
      .lean();
  }

  /** Outgoing requests still counting toward the 50 cap (rejected ones look pending to the sender). */
  async listOutgoing(
    userId: string,
    now: Date,
  ): Promise<MongoEntity<FriendReq>[]> {
    return this.friendReqModel
      .find({
        senderId: new Types.ObjectId(userId),
        status: { $in: [FriendReqStatus.PENDING, FriendReqStatus.REJECTED] },
        ...this.live(now),
      })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
  }

  /** Incoming requests awaiting Accept / Reject. */
  async listIncoming(
    userId: string,
    now: Date,
  ): Promise<MongoEntity<FriendReq>[]> {
    return this.friendReqModel
      .find({
        receiverId: new Types.ObjectId(userId),
        status: FriendReqStatus.PENDING,
        ...this.live(now),
      })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
  }

  async countOutgoing(userId: string, now: Date): Promise<number> {
    return this.friendReqModel.countDocuments({
      senderId: new Types.ObjectId(userId),
      status: { $in: [FriendReqStatus.PENDING, FriendReqStatus.REJECTED] },
      ...this.live(now),
    });
  }

  async countIncoming(userId: string, now: Date): Promise<number> {
    return this.friendReqModel.countDocuments({
      receiverId: new Types.ObjectId(userId),
      status: FriendReqStatus.PENDING,
      ...this.live(now),
    });
  }

  /**
   * → Accepted (expiry removed) while the row still has one of `statuses`
   * (a mutual request may accept a silently rejected one); null otherwise.
   */
  async acceptIfStatus(
    id: string,
    statuses: FriendReqStatus[],
  ): Promise<FriendReqDocument | null> {
    return this.friendReqModel.findOneAndUpdate(
      { _id: id, status: { $in: statuses } },
      { $set: { status: FriendReqStatus.ACCEPTED }, $unset: { expiresAt: 1 } },
      { returnDocument: 'after' },
    );
  }

  /** Pending → Rejected (silent; keeps its expiry); null when no longer pending. */
  async rejectIfPending(id: string): Promise<FriendReqDocument | null> {
    return this.friendReqModel.findOneAndUpdate(
      { _id: id, status: FriendReqStatus.PENDING },
      { $set: { status: FriendReqStatus.REJECTED } },
      { returnDocument: 'after' },
    );
  }

  /** Deletes one row only while it still has the expected status. */
  async deleteIfStatus(
    id: string,
    statuses: FriendReqStatus[],
  ): Promise<FriendReqDocument | null> {
    return this.friendReqModel.findOneAndDelete({
      _id: id,
      status: { $in: statuses },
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
