import { Injectable } from '@nestjs/common';
import { UserAuthProviderRepository } from './repositories/user-auth-provider.repository';
import {
  CreateUserAuthProviderDto,
  UpdateUserAuthProviderDto,
} from './dto/user-auth-provider.dto';
import {
  AuthType,
  UserAuthProvider,
} from './schemas/user-auth-provider.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class UserAuthProviderService {
  constructor(
    private readonly userAuthProviderRepo: UserAuthProviderRepository,
  ) {}

  /** Loads one provider link document by Mongo _id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>> {
    try {
      return await this.userAuthProviderRepo.findById(id, projection);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** All auth provider rows for a user (any status). */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    try {
      return await this.userAuthProviderRepo.findByUserId(userId, projection);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Single provider row for user + auth type (e.g. one Google link). */
  async findByUserIdAndAuthType(
    userId: string,
    authType: AuthType,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider> | null> {
    try {
      return await this.userAuthProviderRepo.findByUserIdAndAuthType(
        userId,
        authType,
        projection,
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Reverse lookup for login: active link by platform id (Google sub, etc.). */
  async findByAuthTypeAndAuthId(
    authType: AuthType,
    authId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider> | null> {
    try {
      return await this.userAuthProviderRepo.findByAuthTypeAndAuthId(
        authType,
        authId,
        projection,
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Inserts a new user ↔ provider association. */
  async create(createUserAuthProviderDto: CreateUserAuthProviderDto) {
    try {
      return await this.userAuthProviderRepo.create(createUserAuthProviderDto);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Patches provider status/metadata by document _id. */
  async updateById(
    id: string,
    updateUserAuthProviderDto: UpdateUserAuthProviderDto,
  ) {
    try {
      return await this.userAuthProviderRepo.update(
        id,
        updateUserAuthProviderDto,
      );
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes one provider link document. */
  async deleteById(id: string) {
    try {
      return await this.userAuthProviderRepo.delete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes every provider row when purging a user account. */
  async deleteByUserId(userId: string) {
    try {
      await this.userAuthProviderRepo.deleteByUserId(userId);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
