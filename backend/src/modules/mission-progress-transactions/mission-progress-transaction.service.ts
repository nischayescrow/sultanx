import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { MissionProgressTransactionRepository } from './repositories/mission-progress-transaction.repository';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { MissionService } from '../mission/mission.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import {
  ClaimMissionRewardDto,
  CompleteMissionDto,
  CreateMissionProgressTransactionDto,
  UpdateMissionProgressTransactionDto,
} from './dto/mission-progress-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MissionProgressTransaction } from './schemas/mission-progress-transaction.schema';
import { MissionProgressStatus } from '../mission/types/mission.type';
import { CreateGameDataTrxnDto } from '../game-data-transaction/dto/game-data-transaction.dto';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import {
  BattlePassService,
  type ClaimedMission,
} from '../battle-pass/battle-pass.service';

@Injectable()
export class MissionProgressTransactionService {
  constructor(
    private readonly trxnRepo: MissionProgressTransactionRepository,
    private readonly missionProgressService: MissionProgressService,
    private readonly missionService: MissionService,
    private readonly gameDataService: GameDataService,
    private readonly gameDataTrxnService: GameDataTrxnService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
    @Optional()
    @Inject(forwardRef(() => BattlePassService))
    private readonly battlePass?: BattlePassService,
  ) {}

  private readonly logger = new Logger(MissionProgressTransactionService.name);

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<MissionProgressTransaction> }> {
    try {
      const findDoc = await this.trxnRepo.findById(id, projection);
      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
  ): Promise<{ data: MongoEntity<MissionProgressTransaction>[] }> {
    try {
      const docs = await this.trxnRepo.findByUserId(userId);
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By User Season Mission. */
  async findByUserSeasonMission(
    userId: string,
    seasonId: number,
    missionId: number,
  ): Promise<{ data: MongoEntity<MissionProgressTransaction> }> {
    try {
      const doc = await this.trxnRepo.findByUserSeasonMission(
        userId,
        seasonId,
        missionId,
      );
      if (!doc) {
        throw new NotFoundException(
          'Mission progress transaction not found for this user/season/mission',
        );
      }
      return { data: doc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Paginated or full list with optional Redis cache. */
  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{
    data: MongoEntity<MissionProgressTransaction>[];
    total: number;
  }> {
    try {
      return await this.trxnRepo.findAll(limit, page);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async create(createDto: CreateMissionProgressTransactionDto) {
    try {
      const existing = await this.trxnRepo.findByUserSeasonMission(
        createDto.userId,
        createDto.seasonId,
        createDto.missionId,
      );
      if (existing) {
        throw new BadRequestException(
          'Mission progress transaction already exists for this user/season/mission',
        );
      }

      return await this.trxnRepo.create(createDto);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateDto: UpdateMissionProgressTransactionDto) {
    try {
      const payload =
        removeUndefined<UpdateMissionProgressTransactionDto>(updateDto);
      return await this.trxnRepo.update(id, payload);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteById(id: string) {
    try {
      return await this.trxnRepo.delete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Marks a mission COMPLETED and creates the completion ledger row.
   * Sequential: claim eligibility depends on this transaction existing.
   */
  async completeMission(dto: CompleteMissionDto) {
    try {
      const { data: progress } =
        await this.missionProgressService.findByUserAndSeason(
          dto.userId,
          dto.seasonId,
        );

      const item = progress.progress.find((p) => p.missionId === dto.missionId);
      if (!item) {
        throw new NotFoundException(
          `Mission "${dto.missionId}" not found in user progress`,
        );
      }

      if (item.status === MissionProgressStatus.LOCKED) {
        throw new BadRequestException('Mission is locked');
      }

      if (item.status === MissionProgressStatus.EXPIRED) {
        throw new BadRequestException('Mission has expired');
      }

      if (item.status === MissionProgressStatus.CLAIMED) {
        throw new BadRequestException('Mission is already claimed');
      }

      if (
        item.status !== MissionProgressStatus.ACTIVE &&
        item.status !== MissionProgressStatus.COMPLETED
      ) {
        throw new BadRequestException('Mission is not active');
      }

      const existingTrxn = await this.trxnRepo.findByUserSeasonMission(
        dto.userId,
        dto.seasonId,
        dto.missionId,
      );
      const userLang = await this.gameSettingService.getUserLang(dto.userId);
      const message = this.localService.translateByI18(
        'common.MissionCompletedSuccessfully',
        userLang,
      );

      if (existingTrxn) {
        if (item.status === MissionProgressStatus.COMPLETED) {
          return { message, transaction: existingTrxn, progress };
        }

        const updatedProgress =
          await this.missionProgressService.updateProgressItemStatus(
            String(progress._id),
            dto.missionId,
            { status: MissionProgressStatus.COMPLETED },
          );
        return {
          message,
          transaction: existingTrxn,
          progress: updatedProgress ?? progress,
        };
      }

      let mission: { rewardId: unknown; isActive?: boolean };
      try {
        const resolved = await this.missionService.findBySeasonAndMissionId(
          dto.seasonId,
          dto.missionId,
        );
        mission = resolved.data;
      } catch (error) {
        if (error instanceof NotFoundException) {
          throw new NotFoundException('Mission do not found!');
        }
        throw error;
      }

      if (mission.isActive === false) {
        throw new BadRequestException('Mission is not active');
      }

      const completedAt = new Date();

      const transaction = await this.trxnRepo.create({
        userId: dto.userId,
        seasonId: dto.seasonId,
        missionId: dto.missionId,
        missionProgressId: String(progress._id),
        rewardId: String(mission.rewardId),
        status: MissionProgressStatus.COMPLETED,
        completedAt,
        acked: false,
      });

      const updatedProgress =
        await this.missionProgressService.updateProgressItemStatus(
          String(progress._id),
          dto.missionId,
          { status: MissionProgressStatus.COMPLETED },
        );

      return {
        message,
        transaction,
        progress: updatedProgress,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Board repair for a current mission whose count already reached the target.
   * Grants the reward once when gameDataTrnxId is missing.
   * When the reward id is already stored, only the progress status becomes CLAIMED.
   */
  async repairReachedMission(dto: CompleteMissionDto): Promise<MissionProgressStatus> {
    try {
      const completed = await this.completeMission(dto);
      const progressDoc = completed.progress;
      if (!progressDoc?._id) {
        throw new NotFoundException(
          'Mission progress not found for this user and season',
        );
      }
      const grantId = this.rewardGrantId(completed.transaction);
      if (grantId) {
        await this.markProgressClaimed(
          progressDoc,
          dto.missionId,
          grantId,
          completed.transaction?.claimedAt,
        );
        return MissionProgressStatus.CLAIMED;
      }

      if (completed.transaction?.status === MissionProgressStatus.CLAIMED) {
        await this.trxnRepo.releaseClaim(String(completed.transaction._id));
      }

      try {
        await this.claimReward(dto);
      } catch (error) {
        if (!this.isAlreadyClaimed(error)) {
          throw error;
        }
        const ledger = await this.trxnRepo.findByUserSeasonMission(
          dto.userId,
          dto.seasonId,
          dto.missionId,
        );
        const existingGrantId = this.rewardGrantId(ledger);
        if (!existingGrantId) {
          return MissionProgressStatus.COMPLETED;
        }
        await this.markProgressClaimed(
          progressDoc,
          dto.missionId,
          existingGrantId,
          ledger?.claimedAt,
        );
      }

      return MissionProgressStatus.CLAIMED;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Reward GameDataTrxn id already stored on a completion ledger. */
  private rewardGrantId(
    transaction: { gameDataTrnxId?: unknown } | null | undefined,
  ): string | null {
    if (!transaction?.gameDataTrnxId) return null;
    return String(transaction.gameDataTrnxId);
  }

  /** Writes CLAIMED without creating another reward. */
  private async markProgressClaimed(
    progress: { _id?: unknown },
    missionId: number,
    gameDataTrnxId: string,
    claimedAt?: Date | null,
  ) {
    await this.missionProgressService.updateProgressItemStatus(
      String(progress._id),
      missionId,
      {
        status: MissionProgressStatus.CLAIMED,
        gameDataTrnxId,
        claimedAt: claimedAt ?? new Date(),
      },
      { throwIfMissing: false },
    );
  }

  /** True when another request already reserved or finished the claim. */
  private isAlreadyClaimed(error: unknown): boolean {
    return String((error as Error)?.message ?? error)
      .toLowerCase()
      .includes('already claimed');
  }

  /**
   * Claims mission reward (same grant path as daily reward).
   * Must be sequential: client needs confirmation and gameDataTrnxId audit link.
   */
  async claimReward(dto: ClaimMissionRewardDto) {
    try {
      // Deleted missions must fail before progress/ledger work so Unity gets a clear 404.
      let mission: { rewardId: unknown; isActive?: boolean } & Partial<ClaimedMission>;
      try {
        const resolved = await this.missionService.findBySeasonAndMissionId(
          dto.seasonId,
          dto.missionId,
        );
        mission = resolved.data;
      } catch (error) {
        if (error instanceof NotFoundException) {
          throw new NotFoundException('Mission do not found!');
        }
        throw error;
      }

      if (mission.isActive === false) {
        throw new BadRequestException('Mission is not active');
      }

      const { data: progress } =
        await this.missionProgressService.findByUserAndSeason(
          dto.userId,
          dto.seasonId,
        );

      const item = progress.progress.find((p) => p.missionId === dto.missionId);

      if (!item) {
        throw new NotFoundException(
          `Mission "${dto.missionId}" not found in user progress`,
        );
      }

      if (item.status === MissionProgressStatus.CLAIMED) {
        throw new BadRequestException('Mission reward already claimed');
      }

      if (item.status === MissionProgressStatus.EXPIRED) {
        throw new BadRequestException('Mission has expired');
      }

      if (item.status !== MissionProgressStatus.COMPLETED) {
        throw new BadRequestException(
          'Mission is not completed; reward cannot be claimed',
        );
      }

      const ledger = await this.trxnRepo.findByUserSeasonMission(
        dto.userId,
        dto.seasonId,
        dto.missionId,
      );

      if (!ledger) {
        throw new BadRequestException(
          'No completion transaction found for this mission',
        );
      }

      if (ledger.status === MissionProgressStatus.CLAIMED) {
        throw new BadRequestException('Mission reward already claimed');
      }

      if (ledger.status !== MissionProgressStatus.COMPLETED) {
        throw new BadRequestException(
          'Mission transaction is not in COMPLETED state',
        );
      }

      const rewardDoc = await this.gameDataService.getGameAndAssetFullDoc(
        String(mission.rewardId),
      );

      const payload: CreateGameDataTrxnDto = {
        userId: dto.userId,
        source: GameDataSource.REWARD_SYSTEM,
        assetName: rewardDoc.assetData.assetName,
        assetType: rewardDoc.assetData.assetType,
        assetId: rewardDoc.assetData.assetId,
        assetDescription:
          rewardDoc.assetData.description !== null
            ? rewardDoc.assetData.description
            : undefined,
        quantity: rewardDoc.gameData.quantity,
        transactionType: GameDataTrxnType.CREDIT,
        isConsumable: rewardDoc.gameData.isConsumable,
        isTradable: rewardDoc.gameData.isTradable,
        expiresAt: rewardDoc.gameData.expiresAt,
      };

      if (rewardDoc.assetData.currencyType !== undefined) {
        payload.currencyType = rewardDoc.assetData.currencyType;
      }

      if (rewardDoc.assetData.rarity !== undefined) {
        payload.rarity = rewardDoc.assetData.rarity;
      }

      const claimedAt = new Date();
      const reserved = await this.trxnRepo.tryReserveClaim(
        String(ledger._id),
        claimedAt,
      );

      if (!reserved) {
        throw new BadRequestException('Mission reward already claimed');
      }

      let rewardTrxn;
      try {
        rewardTrxn = await this.gameDataTrxnService.create(payload);
      } catch (grantError) {
        await this.trxnRepo.releaseClaim(String(ledger._id));
        throw grantError;
      }

      const gameDataTrnxId = String(rewardTrxn.id ?? rewardTrxn._id);

      const transaction = await this.trxnRepo.attachGameDataTrnxId(
        String(ledger._id),
        gameDataTrnxId,
      );

      const updatedProgress =
        await this.missionProgressService.updateProgressItemStatus(
          String(progress._id),
          dto.missionId,
          {
            status: MissionProgressStatus.CLAIMED,
            claimedAt,
            gameDataTrnxId,
          },
          {
            expectedStatus: MissionProgressStatus.COMPLETED,
            throwIfMissing: false,
          },
        );

      // M23: BPXP for the claimed mission on the current Battle Pass (missions
      // are the only BPXP source). Never blocks the claim; replays are no-ops.
      const bpxp = await this.grantBattlePassXp(dto, mission);

      const userLang = await this.gameSettingService.getUserLang(dto.userId);

      return {
        message: this.localService.translateByI18(
          'common.MissionRewardClaimedSuccessfully',
          userLang,
        ),
        transaction,
        progress: updatedProgress ?? progress,
        gameDataTrnxId,
        bpxp,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  private async grantBattlePassXp(
    dto: ClaimMissionRewardDto,
    mission: Partial<ClaimedMission>,
  ): Promise<{ passId: string; bpxp: number } | null> {
    if (!this.battlePass || !mission.type || !mission.taskType) return null;
    try {
      return await this.battlePass.grantForMissionClaim(dto.userId, {
        seasonId: dto.seasonId,
        missionId: dto.missionId,
        type: mission.type,
        day: mission.day ?? null,
        week: mission.week ?? null,
        taskType: mission.taskType,
        mode: String(mission.mode),
        target: Number(mission.target),
        difficulty: String(mission.difficulty),
      });
    } catch (error) {
      this.logger.error(
        `BPXP grant failed user=${dto.userId} mission=${dto.seasonId}:${dto.missionId}`,
        error as Error,
      );
      return null;
    }
  }

  /** Account purge (`mission-trxn` step). */
  deleteByUserId(userId: string): Promise<number> {
    return this.trxnRepo.deleteByUserId(userId);
  }
}
