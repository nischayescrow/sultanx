import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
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

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class UserAuthProviderRepository {
  private readonly logger = new Logger(UserAuthProviderRepository.name);

  constructor(
    @InjectModel(UserAuthProvider.name)
    private userAuthProviderModel: Model<UserAuthProviderDocument>,
  ) {}

  /** Saves provider link with default linkedAt when omitted. */
  async create(
    data: CreateUserAuthProviderDto,
  ): Promise<UserAuthProviderDocument> {
    const doc = new this.userAuthProviderModel({
      ...data,
      linkedAt: data.linkedAt ?? new Date(),
    });

    try {
      return await doc.save();
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        throw new ConflictException(
          'Auth provider is already linked to an account',
        );
      }
      throw error;
    }
  }

  /** Lists provider docs for a user, newest linkedAt first. */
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

  /** ACTIVE provider rows only (unlink “≥2 methods” checks). */
  async findActiveByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    const query = this.userAuthProviderModel
      .find({ userId, status: AuthProviderStatus.ACTIVE })
      .sort({ linkedAt: -1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Finds at most one row per user and auth type. */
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

  /** Login lookup: active provider only, by external platform identifier. */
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

  /** Loads provider by _id or throws NotFoundException. */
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
      this.logger.warn(`User auth provider not found: ${id}`);
      throw new NotFoundException('User auth provider not found!');
    }

    return findDoc;
  }

  /** Updates provider fields and returns the mongoose document. */
  async update(
    id: string,
    data: UpdateUserAuthProviderDto,
  ): Promise<UserAuthProviderDocument> {
    data = removeUndefined(data);
    try {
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
    } catch (error) {
      if (error instanceof InternalServerErrorException) {
        throw error;
      }
      if (isMongoDuplicateKeyError(error)) {
        throw new ConflictException(
          'Auth provider is already linked to an account',
        );
      }
      throw error;
    }
  }

  /** Hard-deletes one provider document by _id. */
  async delete(id: string): Promise<UserAuthProviderDocument> {
    const deleted = await this.userAuthProviderModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting user auth provider!',
      );
    }

    return deleted;
  }

  /** Removes all provider rows for account deletion flows. */
  async deleteByUserId(userId: string) {
    return await this.userAuthProviderModel.deleteMany({ userId });
  }

  /** Atomically stores a guest secret hash only if none is set; false when another request won. */
  async setSecretHashIfMissing(
    id: string,
    secretHash: string,
  ): Promise<boolean> {
    const res = await this.userAuthProviderModel.updateOne(
      {
        _id: id,
        status: AuthProviderStatus.ACTIVE,
        'metaData.secretHash': { $exists: false },
      },
      { $set: { 'metaData.secretHash': secretHash } },
    );
    return res.modifiedCount === 1;
  }
}
