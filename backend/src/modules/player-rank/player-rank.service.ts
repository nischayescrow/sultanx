import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { GameDataService } from '../game-data/game-data.service';
import {
  Language,
  MongoEntity,
  MongoProjection,
} from '../../types/common.type';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { removeUndefined, translate } from '@/utils/helperFunctions';
import {
  CreatePlayerRankDto,
  UpdatePlayerRankDto,
} from './dto/create-playerrank.dto';
import {
  CreatePlayerRankDocDto,
  UpdatePlayerRankDocDto,
} from './dto/player-rank-doc.dto';
import { PlayerRankRepository } from './repositories/player-rank.repository';
import { PlayerRank, PlayerRankStatus } from './schemas/player-rank.schema';
import {
  PlayerRankFindAllResType,
  PlayerRankFullDoc,
  PlayerRankResDoc,
} from './types/player-rank.type';

@Injectable()
export class PlayerRankService {
  constructor(
    private readonly playerRankRepo: PlayerRankRepository,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string): Promise<{ data: PlayerRankFullDoc }> {
    const playerRankId = id.trim();
    let playerRank: MongoEntity<PlayerRank> | null = null;

    const cachedPlayerRank = await this.redisService.get(
      `playerRankData:${playerRankId}`,
    );

    if (cachedPlayerRank) {
      playerRank = JSON.parse(cachedPlayerRank) as MongoEntity<PlayerRank>;
    }

    if (!playerRank) {
      playerRank = await this.playerRankRepo.findById(playerRankId);
      await this.redisService.set(`playerRankData:${playerRankId}`, playerRank);
    }

    return {
      data: await this.toFullDocument(playerRank),
    };
  }

  async findByRank(
    rank: number,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<{ displayName?: string }> {
    if (!projection) {
      const cached = await this.redisService.get(
        `playerRank:${rank}:lang:${lang}`,
      );

      if (cached) {
        return JSON.parse(cached) as { displayName?: string };
      }
    }

    const playerRank = await this.playerRankRepo.findByRankNo(rank, projection);

    const data = {
      ...playerRank,
      displayName: playerRank?.displayName
        ? translate(playerRank.displayName, lang)
        : undefined,
    };

    const result = removeUndefined(data);

    if (!projection) {
      await this.redisService.set(`playerRank:${rank}:lang:${lang}`, result);
    }

    return result;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
  ): Promise<PlayerRankFindAllResType> {
    const playerRanks = await this.playerRankRepo.findAll(limit, page, all);

    return {
      data: await Promise.all(
        playerRanks.data.map((playerRank) =>
          this.toEnglishDocument(playerRank),
        ),
      ),
      total: playerRanks.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<PlayerRankFindAllResType> {
    const playerRanks = await this.playerRankRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: await Promise.all(
        playerRanks.data.map((playerRank) =>
          this.toEnglishDocument(playerRank),
        ),
      ),
      total: playerRanks.total,
      page,
      limit,
    };
  }

  async create(createPlayerRankDto: CreatePlayerRankDto) {
    const existingRank = await this.playerRankRepo.findByRankNo(
      createPlayerRankDto.rank,
    );

    if (existingRank) {
      throw new BadRequestException('Player rank already exists!');
    }

    await this.gameDataService.findById(createPlayerRankDto.rewardId);

    const displayName = createPlayerRankDto.displayName.trim();
    const arabicDisplayName = await this.localService.translateText(
      displayName,
      Language.ARABIC,
    );

    const payload: CreatePlayerRankDocDto = {
      rank: createPlayerRankDto.rank,
      xpToRank: createPlayerRankDto.xpToRank,
      displayName: {
        en: displayName,
        ar: arabicDisplayName,
      },
      rewardId: createPlayerRankDto.rewardId,
      status: createPlayerRankDto.status ?? PlayerRankStatus.ACTIVE,
    };

    await this.playerRankRepo.create(payload);
    await this.invalidateCaches(undefined, createPlayerRankDto.rank);

    return {
      message: 'Player rank created successfully',
    };
  }

  async updateById(id: string, updatePlayerRankDto: UpdatePlayerRankDto) {
    const playerRankId = id.trim();
    const existingPlayerRank = await this.playerRankRepo.findById(playerRankId);
    const payload: UpdatePlayerRankDocDto = {};

    if (updatePlayerRankDto.displayName !== undefined) {
      const displayName = updatePlayerRankDto.displayName.trim();
      payload.displayName = {
        en: displayName,
        ar: await this.localService.translateText(displayName, Language.ARABIC),
      };
    }

    if (updatePlayerRankDto.rank !== undefined) {
      const existingRank = await this.playerRankRepo.findByRankNo(
        updatePlayerRankDto.rank,
      );

      if (existingRank && String(existingRank._id) !== playerRankId) {
        throw new BadRequestException('Player rank already exists!');
      }

      payload.rank = updatePlayerRankDto.rank;
    }

    if (updatePlayerRankDto.rewardId !== undefined) {
      await this.gameDataService.findById(updatePlayerRankDto.rewardId);
      payload.rewardId = updatePlayerRankDto.rewardId;
    }

    if (updatePlayerRankDto.xpToRank !== undefined) {
      payload.xpToRank = updatePlayerRankDto.xpToRank;
    }

    if (updatePlayerRankDto.status !== undefined) {
      payload.status = updatePlayerRankDto.status;
    }

    await this.playerRankRepo.update(playerRankId, payload);
    await this.invalidateCaches(
      playerRankId,
      existingPlayerRank.rank,
      updatePlayerRankDto.rank,
    );

    return {
      message: 'Player rank updated successfully',
    };
  }

  async deleteById(id: string) {
    const playerRankId = id.trim();
    const existingPlayerRank =
      await this.playerRankRepo.deleteById(playerRankId);
    await this.invalidateCaches(playerRankId, existingPlayerRank.rank);

    return {
      message: 'Player rank deleted successfully',
    };
  }

  async getLinkedRewardNames(gameDataId: string): Promise<string[]> {
    return this.playerRankRepo.findNamesByRewardId(gameDataId.trim());
  }

  private async toFullDocument(
    playerRank: MongoEntity<PlayerRank>,
  ): Promise<PlayerRankFullDoc> {
    const reward = await this.gameDataService.findById(
      String(playerRank.rewardId),
    );

    return {
      id: String(playerRank._id),
      rank: playerRank.rank,
      displayName: playerRank.displayName,
      xpToRank: playerRank.xpToRank,
      rewardId: playerRank.rewardId,
      rewardName: reward.data.assetData.assetName,
      quantity: reward.data.quantity,
      status: playerRank.status ?? PlayerRankStatus.NOTACTIVE,
      createdAt: playerRank.createdAt,
      updatedAt: playerRank.updatedAt,
    };
  }

  private async toEnglishDocument(
    playerRank: MongoEntity<PlayerRank>,
  ): Promise<PlayerRankResDoc> {
    const reward = await this.gameDataService.findById(
      String(playerRank.rewardId),
    );

    return {
      id: String(playerRank._id),
      rank: playerRank.rank,
      displayName: playerRank.displayName.en,
      xpToRank: playerRank.xpToRank,
      rewardId: playerRank.rewardId,
      rewardName: reward.data.assetData.assetName.en,
      quantity: reward.data.quantity,
      status: playerRank.status ?? PlayerRankStatus.NOTACTIVE,
      createdAt: playerRank.createdAt,
      updatedAt: playerRank.updatedAt,
    };
  }

  private async invalidateCaches(
    id?: string,
    ...ranks: Array<number | undefined>
  ): Promise<void> {
    const uniqueRanks = [
      ...new Set(ranks.filter((rank) => rank !== undefined)),
    ];

    await Promise.all([
      id ? this.redisService.del(`playerRankData:${id}`) : Promise.resolve(),
      ...uniqueRanks.map((rank) =>
        this.redisService.delPattern(`playerRank:${rank}:lang:*`),
      ),
      this.redisService.delPattern('playerRank:*'),
    ]);
  }
}
