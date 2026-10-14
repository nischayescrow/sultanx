import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { AchievementService } from '../achievement/achievement.service';
import { CarGrabConfigService } from '../challenge/car-grab-config.service';
import { ChallengeService } from '../challenge/challenge.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { MatchHistoryService } from '../match-history/match-history.service';
import { ScoreConfigService } from '../score-config/score-config.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateGameModeDto,
  UpdateGameModeDto,
} from './dto/create-gamemode.dto';
import { GameModeRepository } from './repositories/gamemode.repository';
import { GameMode, GameModeStatus } from './schemas/gameMode.schema';
import {
  GameModeDoc,
  GameModeFindAllResType,
  GameModePayload,
  GameModeResDoc,
} from './types/gamemode.type';
import { Language, MongoEntity } from '../../types/common.type';

@Injectable()
export class GamemodeService {
  constructor(
    private readonly gameModeRepo: GameModeRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderboardService: LeaderboardService,
    @Inject(forwardRef(() => ChallengeService))
    private readonly challengeService: ChallengeService,
    @Inject(forwardRef(() => CarGrabConfigService))
    private readonly carGrabConfigService: CarGrabConfigService,
    @Inject(forwardRef(() => AchievementService))
    private readonly achievementService: AchievementService,
    @Inject(forwardRef(() => ScoreConfigService))
    private readonly scoreConfigService: ScoreConfigService,
    @Inject(forwardRef(() => MatchHistoryService))
    private readonly matchHistoryService: MatchHistoryService,
  ) {}

  async findById(id: string): Promise<{ data: GameModeDoc }> {
    const gameModeId = id.trim();
    let gameMode: MongoEntity<GameMode> | null = null;

    const cachedGameMode = await this.redisService.get(
      `gameModeData:${gameModeId}`,
    );

    if (cachedGameMode) {
      gameMode = JSON.parse(cachedGameMode) as MongoEntity<GameMode>;
    }

    if (!gameMode) {
      gameMode = await this.gameModeRepo.findById(gameModeId);
      await this.redisService.set(`gameModeData:${gameModeId}`, gameMode);
    }

    return {
      data: this.toFullDocument(gameMode),
    };
  }

  async findByIdentity(identity: string): Promise<MongoEntity<GameMode>> {
    const gameMode = await this.gameModeRepo.findByIdentity(identity.trim());

    if (!gameMode) {
      throwNotFoundException('Game mode not found', identity);
    }

    return gameMode;
  }

  async findActiveIds(): Promise<string[]> {
    const gameModeIds = await this.gameModeRepo.findActiveIds();
    return gameModeIds.map((id) => String(id));
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
  ): Promise<GameModeFindAllResType> {
    const gameModes = await this.gameModeRepo.findAll(limit, page, all);

    return {
      data: gameModes.data.map((gameMode) => this.toEnglishDocument(gameMode)),
      total: gameModes.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<GameModeFindAllResType> {
    const gameModes = await this.gameModeRepo.search(text.trim(), limit, page);

    return {
      data: gameModes.data.map((gameMode) => this.toEnglishDocument(gameMode)),
      total: gameModes.total,
      page,
      limit,
    };
  }

  async create(createGameModeDto: CreateGameModeDto) {
    const name = createGameModeDto.name.trim();
    const identity = createGameModeDto.identity.trim();
    const [gameModeWithName, gameModeWithIdentity] = await Promise.all([
      this.gameModeRepo.findByName(name),
      this.gameModeRepo.findByIdentity(identity),
    ]);

    if (gameModeWithName) {
      throw new BadRequestException('Game mode name already exists!');
    }

    if (gameModeWithIdentity) {
      throw new BadRequestException('Game mode identity already exists!');
    }

    const purpose = createGameModeDto.purpose.trim();
    const [arabicName, arabicPurpose] = await Promise.all([
      this.localService.translateText(name, Language.ARABIC),
      this.localService.translateText(purpose, Language.ARABIC),
    ]);

    const payload: GameModePayload = {
      name: {
        en: name,
        ar: arabicName,
      },
      identity,
      purpose: {
        en: purpose,
        ar: arabicPurpose,
      },
      map: createGameModeDto.map?.trim(),
      players: createGameModeDto.players,
      sessionTime: createGameModeDto.sessionTime ?? 2,
      status: createGameModeDto.status ?? GameModeStatus.NOTACTIVE,
    };

    const created = await this.gameModeRepo.create(payload);
    await this.invalidateCaches(String(created._id));
    await this.leaderboardService.seedGameModeLeaderboards(
      String(created._id),
    );

    return {
      message: 'Game mode created successfully',
      id: String(created._id),
    };
  }

  async updateById(id: string, updateGameModeDto: UpdateGameModeDto) {
    const gameModeId = id.trim();
    await this.gameModeRepo.findById(gameModeId);

    const payload: Partial<GameModePayload> = {};

    if (updateGameModeDto.name !== undefined) {
      const name = updateGameModeDto.name.trim();
      const gameModeWithName = await this.gameModeRepo.findByName(name);

      if (gameModeWithName && String(gameModeWithName._id) !== gameModeId) {
        throw new BadRequestException('Game mode name already exists!');
      }

      payload.name = {
        en: name,
        ar: await this.localService.translateText(name, Language.ARABIC),
      };
    }

    if (updateGameModeDto.identity !== undefined) {
      const identity = updateGameModeDto.identity.trim();
      const gameModeWithIdentity =
        await this.gameModeRepo.findByIdentity(identity);

      if (
        gameModeWithIdentity &&
        String(gameModeWithIdentity._id) !== gameModeId
      ) {
        throw new BadRequestException('Game mode identity already exists!');
      }

      payload.identity = identity;
    }

    if (updateGameModeDto.purpose !== undefined) {
      const purpose = updateGameModeDto.purpose.trim();
      payload.purpose = {
        en: purpose,
        ar: await this.localService.translateText(purpose, Language.ARABIC),
      };
    }

    if (updateGameModeDto.map !== undefined) {
      payload.map = updateGameModeDto.map.trim();
    }

    if (updateGameModeDto.players !== undefined) {
      payload.players = updateGameModeDto.players;
    }

    if (updateGameModeDto.sessionTime !== undefined) {
      payload.sessionTime = updateGameModeDto.sessionTime;
    }

    if (updateGameModeDto.status !== undefined) {
      payload.status = updateGameModeDto.status;
    }

    await this.gameModeRepo.update(gameModeId, payload);
    await this.invalidateCaches(gameModeId);

    return {
      message: 'Game mode updated successfully',
    };
  }

  async deleteById(id: string) {
    const gameModeId = id.trim();
    await this.gameModeRepo.findById(gameModeId);

    // Challenges, achievements, etc. resolve their game mode on every read,
    // so deleting a referenced mode would break those lists.
    const references = [
      ['challenges', this.challengeService],
      ['car grab configs', this.carGrabConfigService],
      ['achievements', this.achievementService],
      ['score configs', this.scoreConfigService],
      ['match history', this.matchHistoryService],
    ] as const;
    const usage = await Promise.all(
      references.map(([, service]) => service.isGameModeUsed(gameModeId)),
    );
    const usedBy = references
      .filter((_, index) => usage[index])
      .map(([label]) => label);
    if (usedBy.length) {
      throw new BadRequestException(
        `Game mode is still used by ${usedBy.join(', ')}!`,
      );
    }

    await this.gameModeRepo.deleteById(gameModeId);
    await this.leaderboardService.deleteByGameMode(gameModeId);
    await this.invalidateCaches(gameModeId);

    return {
      message: 'Game mode deleted successfully',
    };
  }

  private toFullDocument(gameMode: MongoEntity<GameMode>): GameModeDoc {
    return {
      id: String(gameMode._id),
      name: gameMode.name,
      identity: gameMode.identity,
      purpose: gameMode.purpose,
      map: gameMode.map,
      players: gameMode.players,
      sessionTime: gameMode.sessionTime,
      status: gameMode.status,
      createdAt: gameMode.createdAt,
      updatedAt: gameMode.updatedAt,
    };
  }

  private toEnglishDocument(gameMode: MongoEntity<GameMode>): GameModeResDoc {
    return {
      id: String(gameMode._id),
      name: gameMode.name.en,
      identity: gameMode.identity,
      purpose: gameMode.purpose.en,
      map: gameMode.map,
      players: gameMode.players,
      sessionTime: gameMode.sessionTime,
      status: gameMode.status,
      createdAt: gameMode.createdAt,
      updatedAt: gameMode.updatedAt,
    };
  }

  private async invalidateCaches(id: string): Promise<void> {
    await Promise.all([
      this.redisService.del(`gameModeData:${id}`),
      this.redisService.del('gameModeData:identityMap'),
      this.redisService.delPattern('gameModeData:all:lang:*'),
      this.redisService.delPattern('matchPlayersData:user:*'),
      this.redisService.delPattern('challenge:*'),
      this.redisService.delPattern('scoreConfig:*'),
    ]);
  }
}
