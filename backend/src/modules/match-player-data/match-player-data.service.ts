import {
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { isValidObjectId, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { MatchHistoryService } from '../match-history/match-history.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './dto/create-match-player-data.dto';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchPlayerData } from './schemas/match-players-data.schema';
import {
  MatchPlayerDataDoc,
  MatchPlayerDataFindAllResType,
  MatchPlayerDataFullDoc,
  MatchPlayerDataPayload,
  CustomRoomSearchParams,
  CustomRoomSearchResult,
} from './types/match-player-data.types';

@Injectable()
export class MatchPlayerDataService {
  constructor(
    private readonly matchPlayerDataRepo: MatchPlayerDataRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => MatchHistoryService))
    private readonly matchHistoryService: MatchHistoryService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: MatchPlayerDataFullDoc }> {
    const playerDataId = id.trim();
    let playerData: MongoEntity<MatchPlayerData> | null = null;
    const cached = await this.redisService.get(
      `matchPlayersData:${playerDataId}`,
    );

    if (cached) {
      playerData = JSON.parse(cached) as MongoEntity<MatchPlayerData>;
    }

    if (!playerData) {
      playerData = await this.matchPlayerDataRepo.findById(playerDataId);
      await this.redisService.set(
        `matchPlayersData:${playerDataId}`,
        playerData,
      );
    }

    return { data: this.toFullDocument(playerData) };
  }

  async findAll(limit = 10, page = 0): Promise<MatchPlayerDataFindAllResType> {
    const playerDataList = await this.matchPlayerDataRepo.findAll(limit, page);

    return {
      data: playerDataList.data.map((playerData) =>
        this.toDocument(playerData),
      ),
      total: playerDataList.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<MatchPlayerDataFindAllResType> {
    const playerDataList = await this.matchPlayerDataRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: playerDataList.data.map((playerData) =>
        this.toDocument(playerData),
      ),
      total: playerDataList.total,
      page,
      limit,
    };
  }

  async searchCustomRooms(
    params: CustomRoomSearchParams,
  ): Promise<CustomRoomSearchResult> {
    const page = params.page ?? 0;
    const limit = params.limit ?? 20;
    const rooms = await this.matchPlayerDataRepo.searchCustomRooms({
      ...params,
      page,
      limit,
    });

    return {
      data: rooms.data,
      total: rooms.total,
      page,
      limit,
    };
  }

  async create(
    userIdOrDto: string | CreateMatchPlayerDataDto,
    dto?: Omit<CreateMatchPlayerDataDto, 'userId'>,
  ): Promise<{ message: string }> {
    const normalizedDto =
      typeof userIdOrDto === 'string'
        ? { ...dto!, userId: userIdOrDto }
        : userIdOrDto;

    const normalizedUserId = normalizedDto.userId.trim();
    const normalizedMatchId = normalizedDto.matchId.trim();

    await this.assertUserExists(normalizedUserId);
    await this.assertMatchExists(normalizedMatchId);

    const payload = this.toPayload(normalizedDto);
    await this.matchPlayerDataRepo.create(payload as MatchPlayerDataPayload);
    await this.invalidateMatchCaches(normalizedMatchId, normalizedUserId);

    return { message: 'Match player data created successfully' };
  }

  async updateById(id: string, dto: UpdateMatchPlayerDataDto) {
    const playerDataId = id.trim();
    const normalizedDto = removeUndefined(dto);
    const current = await this.matchPlayerDataRepo.findById(playerDataId, {
      userId: 1,
      matchId: 1,
    });

    await Promise.all([
      normalizedDto.userId !== undefined
        ? this.assertUserExists(normalizedDto.userId)
        : Promise.resolve(),
      normalizedDto.matchId !== undefined
        ? this.assertMatchExists(normalizedDto.matchId)
        : Promise.resolve(),
    ]);

    const updated = await this.matchPlayerDataRepo.update(
      playerDataId,
      this.toPayload(normalizedDto),
    );

    await Promise.all([
      this.invalidateCaches(
        playerDataId,
        String(updated.userId),
        String(updated.matchId),
      ),
      this.invalidateCaches(
        playerDataId,
        String(current.userId),
        String(current.matchId),
      ),
    ]);

    return { message: 'Match player data updated successfully' };
  }

  async deleteById(id: string) {
    const playerDataId = id.trim();
    const current = await this.matchPlayerDataRepo.findById(playerDataId, {
      userId: 1,
      matchId: 1,
    });

    await this.matchPlayerDataRepo.deleteById(playerDataId);
    await this.invalidateCaches(
      playerDataId,
      String(current.userId),
      String(current.matchId),
    );

    return { message: 'Match player data deleted successfully' };
  }

  /** Last matches of one player (newest first), for the player lookup. */
  async findRecentByUserId(userId: string, limit = 50) {
    if (!isValidObjectId(userId)) return [];
    return this.matchPlayerDataRepo.findRecentByUserId(userId, limit);
  }

  async deleteByUserId(userId: string) {
    const normalizedUserId = userId.trim();
    await this.assertUserExists(normalizedUserId);

    const playerDataList = await this.matchPlayerDataRepo.findByUserIdAll(
      normalizedUserId,
      { _id: 1, userId: 1, matchId: 1 },
    );

    await this.matchPlayerDataRepo.deleteByUserId(normalizedUserId);

    await Promise.all(
      playerDataList.map((playerData) =>
        this.invalidateCaches(
          String(playerData._id),
          String(playerData.userId),
          String(playerData.matchId),
        ),
      ),
    );

    return { message: 'Match player data deleted successfully' };
  }

  private toPayload(
    dto: CreateMatchPlayerDataDto | UpdateMatchPlayerDataDto,
  ): Partial<MatchPlayerDataPayload> {
    const { userId, matchId, ...rest } = removeUndefined(dto);

    return {
      ...rest,
      ...(userId !== undefined && {
        userId: new Types.ObjectId(userId.trim()),
      }),
      ...(matchId !== undefined && {
        matchId: new Types.ObjectId(matchId.trim()),
      }),
    };
  }

  private toFullDocument(
    playerData: MongoEntity<MatchPlayerData>,
  ): MatchPlayerDataFullDoc {
    return {
      id: String(playerData._id),
      userId: String(playerData.userId),
      matchId: String(playerData.matchId),
      roomType: playerData.roomType,
      isPrivateRoom: playerData.isPrivateRoom,
      position: playerData.position,
      stayTop2: playerData.stayTop2 ?? false,
      photoSnaps: playerData.photoSnaps ?? false,
      microChlWon: playerData.microChlWon ?? [],
      finishTimeSec: playerData.finishTimeSec,
      dnfReason: playerData.dnfReason,
      xp: playerData.xp,
      coins: playerData.coins,
      driftScore: playerData.driftScore,
      topSpeed: playerData.topSpeed,
      longestDriftTime: playerData.longestDriftTime ?? 0,
      highestSingleDriftScore: playerData.highestSingleDriftScore ?? 0,
      reachedFinal3: playerData.reachedFinal3 ?? false,
      settled: playerData.settled ?? false,
      settledAt: playerData.settledAt ?? null,
      createdAt: playerData.createdAt,
      updatedAt: playerData.updatedAt,
    };
  }

  private toDocument(
    playerData: MongoEntity<MatchPlayerData>,
  ): MatchPlayerDataDoc {
    return this.toFullDocument(playerData);
  }

  private async assertUserExists(userId: string): Promise<void> {
    const user = await this.userService.findById(userId.trim());

    if (!user?.data) {
      throwNotFoundException('User not found!', userId);
    }
  }

  private async assertMatchExists(matchId: string): Promise<void> {
    const match = await this.matchHistoryService.findById(matchId.trim());

    if (!match?.data) {
      throwNotFoundException('Match not found!', matchId);
    }
  }

  private async invalidateMatchCaches(
    matchId: string,
    userId: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`matchPlayersData:match:${matchId}:${userId}`),
      this.redisService.del(`matchPlayersData:match:${matchId}`),
      this.redisService.del(`matchScoreBoardData:match:${matchId}`),
    ]);
  }

  private async invalidateCaches(
    playerDataId: string,
    userId: string,
    matchId: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`matchPlayersData:${playerDataId}`),
      this.invalidateMatchCaches(matchId, userId),
    ]);
  }
}
