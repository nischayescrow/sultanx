import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';
import { LevelProgressPopUp } from './types/level-progress.type';
import { UserService } from '../user/user.service';
import { UserDocument } from '../user/schemas/user.schema';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { GameDataTrxnCreatePayload } from '../game-data-transaction/dto/game-data-transaction.dto';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { LevelProgress } from './schemas/level-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { QueueService } from '../queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';

@Injectable()
export class LevelProgressService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly levelProgressRepo: LevelProgressRepository,
    private readonly pLevelService: PlayerlevelService,
    private readonly gameDataService: GameDataService,
    private readonly gameDataTrxnService: GameDataTrxnService,
    private readonly queueService: QueueService,
  ) {}

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress>> {
    try {
      const findDoc = await this.levelProgressRepo.findById(id, projection);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress>[]> {
    try {
      const findDocs = await this.levelProgressRepo.findByUserId(
        userId,
        projection,
      );
      return findDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Get User Level Pop Up for API or internal callers. */
  async getUserLevelPopUp(
    userId: string,
    projection?: MongoProjection,
  ): Promise<{ data: Partial<LevelProgressPopUp> | [] }> {
    try {
      const findDoc = await this.levelProgressRepo.getUserLevelPopup(
        userId,
        /** Remove Undefined. */
        removeUndefined({
          currentLevel:
            projection && Object.hasOwn(projection, 'current_level')
              ? projection.current_level
              : undefined,
        }),
      );

      if (!findDoc) {
        return { data: [] };
      }

      if (!findDoc.gameDataTrnxId) {
        return { data: [] };
      }

      const findData = await this.gameDataTrxnService.findById(
        String(findDoc.gameDataTrnxId),
      );

      const data: Partial<LevelProgressPopUp> = {
        current_level: findDoc.currentLevel,
        assetType: findData.assetType,
        assetId: findData.assetId,
        amt_text: `+${findData.quantity}`,
      };

      return { data: removeUndefined<Partial<LevelProgressPopUp>>(data) };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async create(createLevelProgressDto: CreateLevelProgressDto) {
    try {
      const created = await this.levelProgressRepo.create(
        createLevelProgressDto,
      );

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateLevelProgressDto: UpdateLevelProgressDto) {
    try {
      const updated = await this.levelProgressRepo.update(
        id,
        updateLevelProgressDto,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteById(id: string) {
    try {
      const deleted = await this.levelProgressRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(user_id: string) {
    try {
      await this.levelProgressRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies a partial update and returns the saved document. */
  async updatePlayerLevel(userId: string): Promise<{
    user: UserDocument;
    levelPopUp: Partial<LevelProgressPopUp>;
  } | void> {
    const t0 = performance.now();
    const findUser = await this.userService.findByIdFullDoc(userId);
    console.log(
      `[updatePlayerLevel] findByIdFullDoc: ${Math.round(performance.now() - t0)}ms user=${userId}`,
    );
    return this.applyLevelUpsFromUser(findUser);
  }

  /**
   * Level-up from an already-loaded user doc (post $inc wallet).
   * Claims { level, levelTarget } with $set only — never writes totalXp.
   * Builds levelPopUp synchronously and grants inventory in the request.
   * Game-data-trxn rows are queued for audit only.
   */
  async applyLevelUpsFromUser(findUser: {
    _id: unknown;
    totalXp?: number;
    level?: number;
    levelTarget?: number;
  }): Promise<{
    user: UserDocument;
    levelPopUp: Partial<LevelProgressPopUp>;
  } | void> {
    const t0 = performance.now();
    const mark = (label: string, since: number) => {
      const now = performance.now();
      console.log(
        `[applyLevelUps] ${label}: ${Math.round(now - since)}ms (total ${Math.round(now - t0)}ms)`,
      );
      return now;
    };

    if (
      findUser.totalXp === undefined ||
      findUser.levelTarget === undefined ||
      findUser.level === undefined ||
      findUser.totalXp < findUser.levelTarget
    ) {
      console.log(
        `[applyLevelUps] early-return no-level-up total=${Math.round(performance.now() - t0)}ms xp=${findUser.totalXp} target=${findUser.levelTarget} level=${findUser.level}`,
      );
      return;
    }

    let t = t0;
    const currentLevel = findUser.level;
    const userId = String(findUser._id);
    const findPlayerNewLevel = await this.pLevelService.findPlayerLevelFromXp(
      findUser.totalXp,
    );
    t = mark('1.findPlayerLevelFromXp', t);

    const levelArr = Array.from(
      { length: findPlayerNewLevel.level - currentLevel },
      (_, i) => i + currentLevel + 1,
    );

    if (levelArr.length < 1) {
      console.log(
        `[applyLevelUps] early-return empty-levelArr total=${Math.round(performance.now() - t0)}ms`,
      );
      return;
    }

    const levelDocs = await this.pLevelService.findByLevelNos(levelArr);
    t = mark(`2.findByLevelNos(n=${levelArr.length})`, t);

    const levelByNo = new Map(levelDocs.map((lvl) => [lvl.level, lvl]));
    const rewardIds = levelArr.map((lvl) => {
      const doc = levelByNo.get(lvl);
      if (!doc?.rewardId) {
        throw new NotFoundException(`Level ${lvl} reward not found`);
      }
      return String(doc.rewardId);
    });

    const rewards = await this.gameDataService.getGameAndAssetFullDocs(
      rewardIds,
    );
    t = mark(`3.getGameAndAssetFullDocs(n=${rewardIds.length})`, t);

    const now = new Date();
    const progressDocs: CreateLevelProgressDto[] = [];
    const trxns: GameDataTrxnCreatePayload[] = [];
    let levelPopUp: Partial<LevelProgressPopUp> | undefined;

    for (let i = 0; i < levelArr.length; i++) {
      const lvl = levelArr[i];
      const getData = rewards[i];
      const trxnId = new Types.ObjectId();

      const payload: GameDataTrxnCreatePayload = {
        _id: String(trxnId),
        userId,
        source: GameDataSource.REWARD_SYSTEM,
        assetName: getData.assetData.assetName,
        assetType: getData.assetData.assetType,
        assetId: getData.assetData.assetId,
        assetDescription:
          getData.assetData.description !== null
            ? getData.assetData.description
            : undefined,
        quantity: getData.gameData.quantity,
        transactionType: GameDataTrxnType.CREDIT,
        isConsumable: getData.gameData.isConsumable,
        isTradable: getData.gameData.isTradable,
        expiresAt: getData.gameData.expiresAt,
      };

      if (getData.assetData.currencyType !== undefined) {
        payload.currencyType = getData.assetData.currencyType;
      }

      if (getData.assetData.rarity !== undefined) {
        payload.rarity = getData.assetData.rarity;
      }

      trxns.push(payload);
      progressDocs.push({
        userId,
        prevLevel: lvl - 1,
        currentLevel: lvl,
        changedAt: now,
        gameDataTrnxId: String(trxnId),
        acked: false,
      });

      levelPopUp = {
        current_level: lvl,
        assetType: getData.assetData.assetType,
        assetId: getData.assetData.assetId,
        amt_text: `+${getData.gameData.quantity}`,
      };
    }
    t = mark('4.buildPayloads', t);

    if (!levelPopUp) {
      return;
    }

    const findPlayerNextLevel = await this.pLevelService.getPlayerLevelInfo(
      findPlayerNewLevel.level + 1,
    );
    t = mark('5.getPlayerLevelInfo(next)', t);

    const user = await this.userService.setLevelIfHigher(
      userId,
      findPlayerNewLevel.level,
      findPlayerNextLevel.requiredXp,
    );
    t = mark('6.setLevelIfHigher', t);

    if (!user) {
      console.log(
        `[applyLevelUps] early-return setLevelIfHigher-null total=${Math.round(performance.now() - t0)}ms`,
      );
      return;
    }

    await Promise.all([
      this.levelProgressRepo.createMany(progressDocs),
      this.gameDataTrxnService.grantInventoryCredits(trxns),
    ]);
    t = mark('7.createMany+grantInventoryCredits', t);

    await this.enqueueLevelRewardTrxns(userId, trxns);
    mark('8.enqueueLevelRewardTrxns', t);
    console.log(
      `[applyLevelUps] DONE total=${Math.round(performance.now() - t0)}ms user=${userId} levels=${levelArr.join(',')} rewards=${trxns.length}`,
    );

    return {
      user,
      levelPopUp: removeUndefined<Partial<LevelProgressPopUp>>(levelPopUp),
    };
  }

  /** Queues async work for inventory/audit processing. */
  private async enqueueLevelRewardTrxns(
    userId: string,
    trxns: GameDataTrxnCreatePayload[],
  ): Promise<void> {
    if (!trxns.length) return;

    const jobId = `level-rewards-${userId}-${trxns[0]?._id}-${trxns.length}`;

    try {
      await this.queueService.addJob(
        QueueName.GAME_DATA_TRXN,
        JobName.CREATE_ASSET_TRXNS,
        { userId, trxns },
        {
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 100,
          removeOnFail: 50,
        },
      );
    } catch (error) {
      const msg = String((error as Error)?.message ?? error).toLowerCase();
      if (msg.includes('already') || msg.includes('exists')) {
        return;
      }
      console.error('enqueueLevelRewardTrxns failed, inserting audit trxns inline', error);
      await this.gameDataTrxnService.createAuditOnlyMany(trxns);
    }
  }
}
