import { ConflictException, Injectable, Logger } from '@nestjs/common';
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
  private readonly logger = new Logger(UserAuthProviderService.name);

  constructor(
    private readonly userAuthProviderRepo: UserAuthProviderRepository,
  ) {}

  /** Loads one provider link document by Mongo _id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>> {
    return await this.userAuthProviderRepo.findById(id, projection);
  }

  /** All auth provider rows for a user (any status). */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    return await this.userAuthProviderRepo.findByUserId(userId, projection);
  }

  /** ACTIVE provider rows only (disabled/unlinked ignored). */
  async findActiveByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<UserAuthProvider>[]> {
    return await this.userAuthProviderRepo.findActiveByUserId(
      userId,
      projection,
    );
  }

  /** Single provider row for user + auth type (e.g. one Google link). */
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

  /** Reverse lookup for login: active link by platform id (Google sub, etc.). */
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

  /** Inserts a new user ↔ provider association. */
  async create(createUserAuthProviderDto: CreateUserAuthProviderDto) {
    return await this.userAuthProviderRepo.create(createUserAuthProviderDto);
  }

  /**
   * Race-safe bind: returns existing ACTIVE row if insert loses unique-index race.
   * Relies on unique (authType, authId) ACTIVE + ConflictException from create.
   */
  async findOrCreate(
    createUserAuthProviderDto: CreateUserAuthProviderDto,
  ): Promise<{ provider: MongoEntity<UserAuthProvider>; created: boolean }> {
    const existing = await this.userAuthProviderRepo.findByAuthTypeAndAuthId(
      createUserAuthProviderDto.authType,
      createUserAuthProviderDto.authId,
    );

    if (existing) {
      return { provider: existing, created: false };
    }

    try {
      const created = await this.userAuthProviderRepo.create(
        createUserAuthProviderDto,
      );
      
      return {
        provider: created.toObject() as MongoEntity<UserAuthProvider>,
        created: true,
      };
    } catch (error) {
      if (error instanceof ConflictException) {
        const raced = await this.userAuthProviderRepo.findByAuthTypeAndAuthId(
          createUserAuthProviderDto.authType,
          createUserAuthProviderDto.authId,
        );

        if (raced) {
          this.logger.warn(
            `findOrCreate lost race authType=${createUserAuthProviderDto.authType} authId=${createUserAuthProviderDto.authId}`,
          );
          return { provider: raced, created: false };
        }
      }
      throw error;
    }
  }

  /** Patches provider status/metadata by document _id. */
  async updateById(
    id: string,
    updateUserAuthProviderDto: UpdateUserAuthProviderDto,
  ) {
    return await this.userAuthProviderRepo.update(
      id,
      updateUserAuthProviderDto,
    );
  }

  /** Removes one provider link document. */
  async deleteById(id: string) {
    return await this.userAuthProviderRepo.delete(id);
  }

  /** Sets a guest secret hash once (legacy guest claiming a secret). */
  async setSecretHashIfMissing(id: string, secretHash: string) {
    return await this.userAuthProviderRepo.setSecretHashIfMissing(
      id,
      secretHash,
    );
  }

  /** Deletes every provider row when purging a user account. */
  async deleteByUserId(userId: string) {
    await this.userAuthProviderRepo.deleteByUserId(userId);
    return { status: true };
  }
}
