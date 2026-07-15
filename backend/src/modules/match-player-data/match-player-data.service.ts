import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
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
  MatchPlayerDataFindByUserIdResType,
  MatchPlayerDataFullDoc,
  MatchPlayerDataPayload,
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
      await this.redisService.set(`matchPlayersData:${playerDataId}`, playerData);
    }

    return { data: this.toFullDocument(playerData) };
  }

  async findByUserId(
    userId: string,
  ): Promise<MatchPlayerDataFindByUserIdResType> {
    const playerDataList = await this.matchPlayerDataRepo.findByUserIdAll(
      userId.trim(),
    );

    return {
      data: playerDataList.map((playerData) => this.toDocument(playerData)),
    };
  }

  async findByMatchId(matchId: string): Promise<{ data: MatchPlayerDataDoc[] }> {
    const normalizedMatchId = matchId.trim();
    let playerDataList: MongoEntity<MatchPlayerData>[] | null = null;
    const cached = await this.redisService.get(
      `matchPlayersData:match:${normalizedMatchId}`,
    );

    if (cached) {
      playerDataList = JSON.parse(cached) as MongoEntity<MatchPlayerData>[];
    }

    if (!playerDataList) {
      playerDataList =
        await this.matchPlayerDataRepo.findByMatchId(normalizedMatchId);
      await this.redisService.set(
        `matchPlayersData:match:${normalizedMatchId}`,
        playerDataList,
      );
    }

    return {
      data: playerDataList.map((playerData) => this.toDocument(playerData)),
    };
  }

  async findAllByUserId(
    userId: string,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    return this.matchPlayerDataRepo.findByUserIdAll(userId.trim());
  }

  async findByUserAndModeId(
    userId: string,
    gameMode: string,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    return this.matchPlayerDataRepo.findByUserIdAndModeId(
      userId.trim(),
      gameMode.trim(),
    );
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<MatchPlayerDataFindAllResType> {
    const playerDataList = await this.matchPlayerDataRepo.findAll(
      limit,
      page,
      all,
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

  async create(
    userId: string,
    dto: Omit<CreateMatchPlayerDataDto, 'userId'>,
  ): Promise<{ message: string }>;
  async create(dto: CreateMatchPlayerDataDto): Promise<{ message: string }>;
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

    const payload = this.buildPayload(normalizedDto);
    await this.matchPlayerDataRepo.create(payload);
    await this.invalidateMatchCaches(normalizedMatchId, normalizedUserId);

    return { message: 'Match player data created successfully' };
  }

  async updateById(id: string, dto: UpdateMatchPlayerDataDto) {
    const playerDataId = id.trim();
    const current = await this.matchPlayerDataRepo.findById(playerDataId, {
      userId: 1,
      matchId: 1,
    });

    if (dto.userId !== undefined) {
      await this.assertUserExists(dto.userId);
    }

    if (dto.matchId !== undefined) {
      await this.assertMatchExists(dto.matchId);
    }

    const payload: Partial<MatchPlayerDataPayload> = {};

    if (dto.userId !== undefined) {
      payload.userId = new Types.ObjectId(dto.userId.trim());
    }

    if (dto.matchId !== undefined) {
      payload.matchId = new Types.ObjectId(dto.matchId.trim());
    }

    if (dto.roomType !== undefined) payload.roomType = dto.roomType;
    if (dto.isPrivateRoom !== undefined) payload.isPrivateRoom = dto.isPrivateRoom;
    if (dto.isMaster !== undefined) payload.isMaster = dto.isMaster;
    if (dto.carId !== undefined) {
      payload.carId = dto.carId ? new Types.ObjectId(dto.carId.trim()) : null;
    }
    if (dto.position !== undefined) payload.position = dto.position;
    if (dto.stayTop2 !== undefined) payload.stayTop2 = dto.stayTop2;
    if (dto.photoSnaps !== undefined) payload.photoSnaps = dto.photoSnaps;
    if (dto.microChlWon !== undefined) payload.microChlWon = dto.microChlWon;
    if (dto.finished !== undefined) payload.finished = dto.finished;
    if (dto.finishTimeSec !== undefined) payload.finishTimeSec = dto.finishTimeSec;
    if (dto.dnfReason !== undefined) payload.dnfReason = dto.dnfReason;
    if (dto.xp !== undefined) payload.xp = dto.xp;
    if (dto.coins !== undefined) payload.coins = dto.coins;
    if (dto.driftScore !== undefined) payload.driftScore = dto.driftScore;
    if (dto.topSpeed !== undefined) payload.topSpeed = dto.topSpeed;
    if (dto.nitroUsage !== undefined) payload.nitroUsage = dto.nitroUsage;
    if (dto.crashes !== undefined) payload.crashes = dto.crashes;

    const updated = await this.matchPlayerDataRepo.update(
      playerDataId,
      removeUndefined(payload),
    );

    await this.invalidateCaches(
      playerDataId,
      String(updated.userId),
      String(updated.matchId),
    );
    await this.invalidateCaches(
      playerDataId,
      String(current.userId),
      String(current.matchId),
    );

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

  private buildPayload(dto: CreateMatchPlayerDataDto): MatchPlayerDataPayload {
    const payload: MatchPlayerDataPayload = {
      userId: new Types.ObjectId(dto.userId.trim()),
      matchId: new Types.ObjectId(dto.matchId.trim()),
      isMaster: dto.isMaster,
      position: dto.position,
      finished: dto.finished,
      finishTimeSec: dto.finishTimeSec,
      xp: dto.xp,
      coins: dto.coins,
      driftScore: dto.driftScore,
      topSpeed: dto.topSpeed,
      nitroUsage: dto.nitroUsage,
      crashes: dto.crashes,
    };

    if (dto.roomType !== undefined) payload.roomType = dto.roomType;
    if (dto.isPrivateRoom !== undefined) payload.isPrivateRoom = dto.isPrivateRoom;
    if (dto.carId !== undefined) {
      payload.carId = new Types.ObjectId(dto.carId.trim());
    }
    if (dto.stayTop2 !== undefined) payload.stayTop2 = dto.stayTop2;
    if (dto.photoSnaps !== undefined) payload.photoSnaps = dto.photoSnaps;
    if (dto.microChlWon !== undefined) payload.microChlWon = dto.microChlWon;
    if (dto.dnfReason !== undefined) payload.dnfReason = dto.dnfReason;

    return payload;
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
      isMaster: playerData.isMaster,
      carId: playerData.carId ? String(playerData.carId) : null,
      position: playerData.position,
      stayTop2: playerData.stayTop2,
      photoSnaps: playerData.photoSnaps,
      microChlWon: playerData.microChlWon,
      finished: playerData.finished,
      finishTimeSec: playerData.finishTimeSec,
      dnfReason: playerData.dnfReason,
      xp: playerData.xp,
      coins: playerData.coins,
      driftScore: playerData.driftScore,
      topSpeed: playerData.topSpeed,
      nitroUsage: playerData.nitroUsage,
      crashes: playerData.crashes,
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
      throw new NotFoundException('User not found!');
    }
  }

  private async assertMatchExists(matchId: string): Promise<void> {
    const match = await this.matchHistoryService.findById(matchId.trim());

    if (!match?.data) {
      throw new NotFoundException('Match not found!');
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
