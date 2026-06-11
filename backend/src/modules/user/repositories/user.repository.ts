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

@Injectable()
export class UserRepository {
  constructor(
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
  ) {}

  async create(data: CreateUserDto): Promise<UserDocument> {
    const user = new this.userModel(data);
    return await user.save();
  }

  async findByAuthId(auth_id: string, all: boolean = false) {
    console.log('auth_id: string: ', auth_id);

    const findQuery = all
      ? {
          auth_id,
        }
      : { auth_id, acc_status: UserAccStatus.ACTIVE };

    const findUser = await this.userModel.findOne(findQuery);

    if (!findUser) {
      return null;
    }

    return findUser;
  }

  async findById(id: string, all: boolean = false) {
    const findQuery = all
      ? {
          _id: id,
        }
      : {
          $and: [{ _id: id }, { acc_status: UserAccStatus.ACTIVE }],
        };

    const findUser = await this.userModel.findOne(findQuery);

    if (!findUser) {
      return null;
    }

    return findUser;
  }

  async search(
    user_id: string,
    text: string,
    limit: number = 100,
    page: number = 1,
  ): Promise<{ users: UserDocument[]; total: number }> {
    const skip = (page - 1) * limit;
    const searchText = text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const friends = await this.friendReqService.getAllFriend(user_id);

    const friendsList = friends.data.map((frn) => frn.friend_id);

    const userSentReqs = await this.friendReqService.getUserSentReqs(user_id);

    const userReceviedReqs =
      await this.friendReqService.getUserReceivedReqs(user_id);

    const userSentReqReceivers = userSentReqs.data.map((rq) => rq.receiver.id);

    const userReceviedReqSenders = userReceviedReqs.data.map(
      (rq) => rq.sender.id,
    );

    // const pendingReqUsers = [
    //   ...userSentReqReceivers,
    //   ...userReceviedReqSenders,
    // ];

    // const findQuery = {
    //   $and: [
    //     { _id: { $ne: user_id } },
    //     { _id: { $nin: friendsList } },
    //     { _id: { $nin: pendingReqUsers } },
    //     { first_name: { $regex: text, $options: 'i' } },
    //     { acc_status: UserAccStatus.ACTIVE },
    //   ],
    // };

    let ignoreUsers: string[] | Types.ObjectId[] = [
      ...userSentReqReceivers,
      ...userReceviedReqSenders,
      ...friendsList,
    ];

    ignoreUsers = ignoreUsers.map((id) => new Types.ObjectId(id));

    if (isValidObjectId(searchText)) {
      console.log('skip: ', skip);

      const findQuery: Record<string, any>[] = [
        {
          _id: {
            $ne: new Types.ObjectId(user_id),
            $nin: ignoreUsers,
            $eq: new Types.ObjectId(searchText),
          },
        },
        { acc_status: UserAccStatus.ACTIVE },
      ];

      const totalUsers = await this.userModel.countDocuments({
        $and: findQuery,
      });

      const users = await this.userModel
        .find({ $and: findQuery })
        .limit(limit)
        .skip(skip);

      console.log('users-result-id: ', users);

      return {
        users,
        total: totalUsers,
      };
    } else {
      console.log('skip: ', skip);

      const result = await this.userModel.aggregate([
        {
          $addFields: {
            score: {
              $switch: {
                branches: [
                  {
                    case: {
                      $eq: [
                        { $toLower: '$first_name' },
                        searchText.toLowerCase(),
                      ],
                    },
                    then: 3, // exact match
                  },
                  {
                    case: {
                      $regexMatch: {
                        input: { $toLower: '$first_name' },
                        regex: `^${searchText.toLowerCase()}`,
                      },
                    },
                    then: 2, // starts with
                  },
                  {
                    case: {
                      $regexMatch: {
                        input: { $toLower: '$first_name' },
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
            acc_status: UserAccStatus.ACTIVE,
          },
        },
        {
          $sort: {
            score: -1,
            first_name: 1,
          },
        },
        {
          $facet: {
            data: [
              {
                $sort: {
                  score: -1,
                  first_name: 1,
                },
              },
              { $skip: skip },
              { $limit: limit },
            ],
            totalCount: [
              {
                $count: 'count',
              },
            ],
          },
        },
      ]);

      console.log('users-result-text: ', result);

      return {
        users: result[0].data,
        total: result[0].totalCount[0]?.count ?? 0,
      };
    }
  }

  async findAll(): Promise<UserDocument[]> {
    return await this.userModel.find({});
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
