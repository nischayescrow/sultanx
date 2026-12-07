import {
  forwardRef,
  Inject,
  Injectable,
  BadRequestException,
} from '@nestjs/common';
import { Language } from '@/types/common.type';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { DefaultGameSetting } from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class GameSettingService {
  constructor(
    private readonly gameSettingRepo: GameSettingRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
  ) {}

  async create(
    userId: string,
    createGameSettingDto: CreateGameSettingDto = DefaultGameSetting,
  ) {
    const normalizedUserId = userId.trim();
    await this.userService.findById(normalizedUserId);

    const findSetting =
      await this.gameSettingRepo.findByUserId(normalizedUserId);

    if (findSetting) {
      throw new BadRequestException('Game setting already exists!');
    }

    await this.gameSettingRepo.create(normalizedUserId, createGameSettingDto);

    return {
      message: 'Game setting created successfully',
    };
  }

  async createDefaultForUser(userId: string) {
    return this.create(userId, DefaultGameSetting);
  }

  async deleteById(id: string) {
    const deleted = await this.gameSettingRepo.delete(id.trim());

    if (!deleted) {
      throw new BadRequestException('Game setting not found!');
    }

    await this.invalidateCaches(String(deleted._id), String(deleted.userId));

    return {
      message: 'Game setting deleted successfully',
    };
  }

  async deleteByUserId(userId: string) {
    const normalizedUserId = userId.trim();
    const deleted = await this.gameSettingRepo.deleteByUserId(normalizedUserId);

    if (deleted) {
      await this.invalidateCaches(String(deleted._id), normalizedUserId);
    } else {
      await Promise.all([
        this.redisService.del(`gameSettingData:user:${normalizedUserId}`),
        this.redisService.del(`userLang:user:${normalizedUserId}`),
      ]);
    }

    return {
      message: 'Game setting deleted successfully',
      status: true,
    };
  }

  async findLanguagesByUserIds(
    userIds: string[],
  ): Promise<Map<string, Language>> {
    const rows = await this.gameSettingRepo.findLanguagesByUserIds(userIds);
    return new Map(rows.map((row) => [row.userId, row.language]));
  }

  private async invalidateCaches(
    gameSettingId: string,
    userId: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`gameSettingData:${gameSettingId}`),
      this.redisService.del(`gameSettingData:user:${userId}`),
      this.redisService.del(`userLang:user:${userId}`),
    ]);
  }
}
