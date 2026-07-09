import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { User, UserAccStatus, UserDocument } from '../schemas/user.schema';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';
import { CreateUserDto, UpdateUserDto } from '../dto/create-user.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { FriendReqRepository } from '@/modules/friend-req/repository/friend-req.repository';

@Injectable()
export class UserRepository {
  constructor(
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
    @Inject(forwardRef(() => FriendReqRepository))
    private readonly friendReqRepo: FriendReqRepository,
  ) {}

  async create(data: CreateUserDto): Promise<UserDocument> {
    const user = new this.userModel(data);
    return await user.save();
  }

  async findByAuthId(
    authId: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    const findQuery = all
      ? {
          authId,
        }
      : { authId, accStatus: UserAccStatus.ACTIVE };

    const query = this.userModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      return null;
    }

    return findDoc;
  }

  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    const findQuery = all
      ? {
          _id: id,
        }
      : {
          $and: [{ _id: id }, { accStatus: UserAccStatus.ACTIVE }],
        };

    const query = this.userModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
      query.select('-password');
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      return null;
    }

    return findDoc;
  }

  async search(
    user_id: string,
    text: string,
    limit: number = 100,
    page: number = 1,
    projection?: MongoProjection,
  ): Promise<{ data: UserDocument[]; total: number }> {
    const skip = (page - 1) * limit;
    const searchText = text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const friends = await this.friendReqRepo.getAllFriend(user_id);
    const friendList: Types.ObjectId[] = friends.map(
      (frn) => new Types.ObjectId(frn),
    );

    const userSentReqs = await this.friendReqRepo.getUserSentReqs(user_id, {
      receiverId: 1,
    });

    const userReceviedReqs = await this.friendReqRepo.getUserReceivedReqs(
      user_id,
      { senderId: 1 },
    );

    const userSentReqReceivers = userSentReqs.map((rq) => rq.receiverId);

    const userReceviedReqSenders = userReceviedReqs.map((rq) => rq.senderId);

    let ignoreUsers: Types.ObjectId[] = [
      ...userSentReqReceivers,
      ...userReceviedReqSenders,
      ...friendList,
    ];

    if (isValidObjectId(searchText)) {
      const findQuery: Record<string, any>[] = [
        {
          _id: {
            $ne: new Types.ObjectId(user_id),
            $nin: ignoreUsers,
            $eq: new Types.ObjectId(searchText),
          },
        },
        { accStatus: UserAccStatus.ACTIVE },
      ];

      const totalUsers = await this.userModel.countDocuments({
        $and: findQuery,
      });

      const query = this.userModel
        .find({ $and: findQuery })
        .limit(limit)
        .skip(skip);

      if (projection) {
        query.select(projection);
      }

      const findDocs = await query.lean();

      return {
        data: findDocs,
        total: totalUsers,
      };
    } else {
      const result = await this.userModel.aggregate([
        {
          $addFields: {
            score: {
              $switch: {
                branches: [
                  {
                    case: {
                      $eq: [
                        { $toLower: '$firstName' },
                        searchText.toLowerCase(),
                      ],
                    },
                    then: 3, // exact match
                  },
                  {
                    case: {
                      $regexMatch: {
                        input: { $toLower: '$firstName' },
                        regex: `^${searchText.toLowerCase()}`,
                      },
                    },
                    then: 2, // starts with
                  },
                  {
                    case: {
                      $regexMatch: {
                        input: { $toLower: '$firstName' },
                        regex: searchText.toLowerCase(),
                      },
                    },
                    then: 1, // contains
                  },
                ],
                default: 0,
              },
            },
          },
        },
        {
          $match: {
            score: { $gt: 0 },
            _id: { $ne: new Types.ObjectId(user_id), $nin: ignoreUsers },
            accStatus: UserAccStatus.ACTIVE,
          },
        },
        {
          $sort: {
            score: -1,
            firstName: 1,
          },
        },
        {
          $facet: {
            data:
              projection !== undefined
                ? [
                    {
                      $project: projection,
                    },
                    { $skip: skip },
                    { $limit: limit },
                  ]
                : [{ $skip: skip }, { $limit: limit }],
            totalCount: [
              {
                $count: 'count',
              },
            ],
          },
        },
      ]);

      // console.log('users-result-text: ', result);

      return {
        data: result[0].data,
        total: result[0].totalCount[0]?.count ?? 0,
      };
    }
  }

  async findAll(projection?: MongoProjection): Promise<MongoEntity<User>[]> {
    const query = this.userModel.find({});

    if (projection) {
      query.select(projection);
      query.select('-password');
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async update(id: string, data: UpdateUserDto): Promise<UserDocument | null> {
    return await this.userModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  async delete(id: string): Promise<UserDocument | null> {
    return await this.userModel.findByIdAndDelete(id);
  }
}
