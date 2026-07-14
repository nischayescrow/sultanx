import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { User, UserAccStatus, UserDocument } from '../schemas/user.schema';

@Injectable()
export class UserRepository {
  constructor(
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
  ) {}

  async create(data: Partial<UserDocument>): Promise<UserDocument> {
    const user = new this.userModel(data);
    return await user.save();
  }

  async findByAuthId(auth_id: string) {
    const findUser = await this.userModel.findOne({ auth_id });

    if (!findUser) {
      return null;
    }

    return findUser;
  }

  async findById(id: string) {
    const findQuery = {
      _id: id,
    };

    const findUser = await this.userModel.findOne(findQuery);

    if (!findUser) {
      return null;
    }

    return findUser;
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ users: UserDocument[]; total: number }> {
    const findQuery: any[] = [
      { first_name: { $regex: text, $options: 'i' } },
      { last_name: { $regex: text, $options: 'i' } },
      { email: { $regex: text, $options: 'i' } },
    ];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push({ _id: new Types.ObjectId(text) });
    }

    const skip = page * limit;
    const totalUsers = await this.userModel.countDocuments({ $or: findQuery });

    return {
      users: await this.userModel
        .find({ $or: findQuery })
        .limit(limit)
        .skip(skip),
      total: totalUsers,
    };
  }

  async findAll(): Promise<UserDocument[]> {
    return await this.userModel.find();
  }

  async findAllIds(): Promise<Types.ObjectId[]> {
    const users = await this.userModel.find({}, { _id: 1 }).lean();
    return users.map((user) => user._id);
  }

  async update(
    id: string,
    data: Partial<UserDocument>,
  ): Promise<UserDocument | null> {
    console.log('id', id, 'data: ', data);

    return await this.userModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });
  }

  async delete(id: string): Promise<UserDocument | null> {
    return await this.userModel.findByIdAndDelete(id);
  }
}
