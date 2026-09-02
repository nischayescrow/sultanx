import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { CreateUserDto, UpdateUserDto } from '../dto/create-user.dto';
import { User, UserDocument } from '../schemas/user.schema';
import { UserPayload } from '../types/user.type';

interface UserListResult {
  data: MongoEntity<User>[];
  total: number;
}

@Injectable()
export class UserRepository {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  async create(data: CreateUserDto | UserPayload): Promise<MongoEntity<User>> {
    const user = await this.userModel.create(data);
    return user.toObject();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<User> | null> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.userModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  private excludeSelfFilter(excludeUserId?: string): Record<string, unknown> {
    if (!excludeUserId || !isValidObjectId(excludeUserId)) {
      return {};
    }

    return { _id: { $ne: new Types.ObjectId(excludeUserId) } };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
    excludeUserId?: string,
  ): Promise<UserListResult> {
    const filter = this.excludeSelfFilter(excludeUserId);
    const query = this.userModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.userModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
    excludeUserId?: string,
  ): Promise<UserListResult> {
    const searchText = text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const skip = page * limit;
    const matchConditions: Record<string, unknown>[] = [];
    const selfFilter = this.excludeSelfFilter(excludeUserId);

    if (isValidObjectId(searchText)) {
      matchConditions.push({ _id: new Types.ObjectId(searchText) });
    } else if (/^\d{10}$/.test(text.trim())) {
      matchConditions.push({ playerId: text.trim() });
    } else {
      matchConditions.push(
        { firstName: { $regex: searchText, $options: 'i' } },
        { lastName: { $regex: searchText, $options: 'i' } },
      );
    }

    const findQuery = {
      $and: [{ $or: matchConditions }, selfFilter],
    };

    const query = this.userModel
      .find(findQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.userModel.countDocuments(findQuery),
    ]);

    return { data, total };
  }

  async findAllIds(): Promise<Types.ObjectId[]> {
    const users = await this.userModel.find({}, { _id: 1 }).lean();
    return users.map((user) => user._id);
  }

  async update(
    id: string,
    data: UpdateUserDto,
  ): Promise<MongoEntity<User>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const payload = removeUndefined(data) as UserPayload;
    const updated = await this.userModel
      .findByIdAndUpdate(id, payload, { returnDocument: 'after' })
      .lean();

    if (!updated) {
      throwNotFoundException('User not found!', id);
    }

    return updated;
  }

  async deleteById(id: string): Promise<MongoEntity<User>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid user id!');
    }

    const deleted = await this.userModel.findByIdAndDelete(id).lean();

    if (!deleted) {
      throwNotFoundException('User not found!', id);
    }

    return deleted;
  }

  static walletField(currency: 'RC' | 'RG'): 'totalRc' | 'totalRg' {
    return currency === 'RC' ? 'totalRc' : 'totalRg';
  }

  async adjustWalletBalance(
    id: string,
    currency: 'RC' | 'RG',
    delta: number,
  ): Promise<{ balanceBefore: number; balanceAfter: number } | null> {
    const field = UserRepository.walletField(currency);
    const filter: Record<string, unknown> = { _id: id };

    if (delta < 0) {
      filter[field] = { $gte: -delta };
    }

    const updated = await this.userModel.findOneAndUpdate(
      filter,
      { $inc: { [field]: delta } },
      { returnDocument: 'after' },
    );

    if (!updated) {
      return null;
    }

    const balanceAfter = updated[field] as number;
    return { balanceBefore: balanceAfter - delta, balanceAfter };
  }
}
