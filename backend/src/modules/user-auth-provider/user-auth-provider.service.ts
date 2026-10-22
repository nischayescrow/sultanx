import { Injectable } from '@nestjs/common';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  CreateUserAuthProviderDto,
  UpdateUserAuthProviderDto,
} from './dto/user-auth-provider.dto';
import { UserAuthProviderRepository } from './repositories/user-auth-provider.repository';
import {
  AuthType,
  UserAuthProvider,
} from './schemas/user-auth-provider.schema';

@Injectable()
export class UserAuthProviderService {
  constructor(
    private readonly userAuthProviderRepo: UserAuthProviderRepository,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>> {
    return await this.userAuthProviderRepo.findById(id, projection);
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    return await this.userAuthProviderRepo.findByUserId(userId, projection);
  }

  async findByUserIdAndAuthType(
    userId: string,
    authType: AuthType,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider> | null> {
    return await this.userAuthProviderRepo.findByUserIdAndAuthType(
      userId,
      authType,
      projection,
    );
  }

  async findByAuthTypeAndAuthId(
    authType: AuthType,
    authId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider> | null> {
    return await this.userAuthProviderRepo.findByAuthTypeAndAuthId(
      authType,
      authId,
      projection,
    );
  }

  /** Email sign-in rows of these users (staff list, ADM-47). */
  async findEmailRowsByUserIds(
    userIds: string[],
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    return this.userAuthProviderRepo.findByUserIdsAndAuthType(
      userIds,
      AuthType.EMAIL,
    );
  }

  async create(createUserAuthProviderDto: CreateUserAuthProviderDto) {
    return await this.userAuthProviderRepo.create(createUserAuthProviderDto);
  }

  async updateById(
    id: string,
    updateUserAuthProviderDto: UpdateUserAuthProviderDto,
  ) {
    return await this.userAuthProviderRepo.update(
      id,
      updateUserAuthProviderDto,
    );
  }

  async deleteById(id: string) {
    return await this.userAuthProviderRepo.delete(id);
  }

  async deleteByUserId(userId: string) {
    await this.userAuthProviderRepo.deleteByUserId(userId);
    return { status: true };
  }
}
