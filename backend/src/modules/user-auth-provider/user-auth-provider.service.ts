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

  async create(createUserAuthProviderDto: CreateUserAuthProviderDto) {
    try {
      return await this.userAuthProviderRepo.create(createUserAuthProviderDto);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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

  async deleteById(id: string) {
    try {
      return await this.userAuthProviderRepo.delete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
