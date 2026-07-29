import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  AuthProviderStatus,
  AuthType,
  UserAuthProvider,
  UserAuthProviderDocument,
} from '../schemas/user-auth-provider.schema';
import {
  CreateUserAuthProviderDto,
  UpdateUserAuthProviderDto,
} from '../dto/user-auth-provider.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class UserAuthProviderRepository {
  constructor(
    @InjectModel(UserAuthProvider.name)
    private userAuthProviderModel: Model<UserAuthProviderDocument>,
  ) {}

  async create(
    data: CreateUserAuthProviderDto,
  ): Promise<UserAuthProviderDocument> {
    const doc = new this.userAuthProviderModel({
      ...data,
      linkedAt: data.linkedAt ?? new Date(),
    });
    return await doc.save();
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    const query = this.userAuthProviderModel
      .find({ userId })
      .sort({ linkedAt: -1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  async findByUserIdAndAuthType(
    userId: string,
    authType: AuthType,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider> | null> {
    const query = this.userAuthProviderModel.findOne({ userId, authType });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc ?? null;
  }

  async findByAuthTypeAndAuthId(
    authType: AuthType,
    authId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider> | null> {
    const query = this.userAuthProviderModel.findOne({
      authType,
      authId,
      status: AuthProviderStatus.ACTIVE,
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>> {
    const query = this.userAuthProviderModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('User auth provider not found!', id);
      throw new NotFoundException('User auth provider not found!');
    }

    return findDoc;
  }

  async update(
    id: string,
    data: UpdateUserAuthProviderDto,
  ): Promise<UserAuthProviderDocument> {
    data = removeUndefined(data);
    const updated = await this.userAuthProviderModel.findByIdAndUpdate(
      id,
      data,
      { returnDocument: 'after' },
    );

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating user auth provider!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<UserAuthProviderDocument> {
    const deleted = await this.userAuthProviderModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting user auth provider!',
      );
    }

    return deleted;
  }

  async deleteByUserId(userId: string) {
    return await this.userAuthProviderModel.deleteMany({ userId });
  }
}
