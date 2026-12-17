import { forwardRef, Inject, Injectable } from '@nestjs/common';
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
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { LevelProgress } from './schemas/level-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { QueueService } from '../queue/queue.service';
import {
  LevelRewardService,
  type LevelUpGrant,
} from '../reward-grant/level-reward.service';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import { LEVEL_CAP } from '../playerlevel/level-curve';
import { AssetType } from '../assetData/schemas/assetData.schema';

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
    @Inject(forwardRef(() => LevelRewardService))
    private readonly levelRewards: LevelRewardService,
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

      const data: Partial<LevelProgressPopUp> = {
        current_level: findDoc.currentLevel,
        amt_text: '+1',
        item_code: findDoc.itemCode ?? undefined,
        rc: findDoc.rcGranted ?? undefined,
        is_max_level: findDoc.currentLevel >= LEVEL_CAP,
      };

      if (findDoc.gameDataTrnxId) {
        const findData = await this.gameDataTrxnService.findById(
          String(findDoc.gameDataTrnxId),
        );
        data.assetType = findData.assetType;
        data.assetId = findData.assetId;
        data.amt_text = `+${findData.quantity}`;
      } else if (!findDoc.itemCode) {
        // Legacy row without a grant: nothing to show.
        return { data: [] };
      }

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
   * Level-ups from an already-loaded user doc (after an LXP grant). The level
   * comes from the 100 × N curve, capped at Level 50 (M08 B3). Each level
   * reached pays `economy.level_up_rc` RC through the ledger and the level's
   * item from `level_rewards` (B4), once per player and level (reward grant
   * key), so concurrent or repeated calls pay once. Then { level,
   * levelTarget, isMaxLevel } is claimed with $set only; never writes totalXp.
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
    if (findUser.totalXp === undefined || findUser.level === undefined) {
      return;
    }

    const userId = String(findUser._id);
    const currentLevel = findUser.level;
    const reached = this.pLevelService.findPlayerLevelFromXp(findUser.totalXp);
    if (reached.level <= currentLevel) {
      return;
    }

    const grants: LevelUpGrant[] = [];
    for (let lvl = currentLevel + 1; lvl <= reached.level; lvl++) {
      grants.push(
        await this.levelRewards.grantLevel(userId, lvl, {
          lxpTotal: findUser.totalXp,
        }),
      );
    }

    const user = await this.userService.setLevelIfHigher(
      userId,
      reached.level,
      reached.levelTarget,
    );
    if (!user) {
      // Another call already claimed these levels (and wrote their rows).
      return;
    }

    // BF69: a level reached again after a voided match took its LXP back was
    // paid and shown the first time; it gets no second row and no pop-up.
    const again = grants.filter((grant) => !grant.created);
    const shown =
      again.length > 0
        ? await this.levelProgressRepo.paidLevels(
            userId,
            again.map((grant) => grant.level),
          )
        : new Set<number>();
    const fresh = grants.filter((grant) => !shown.has(grant.level));
    if (fresh.length === 0) return;

    const now = new Date();
    await this.levelProgressRepo.createMany(
      fresh.map((grant) => ({
        userId,
        prevLevel: grant.level - 1,
        currentLevel: grant.level,
        changedAt: now,
        // The grant row id is the inventory audit row id (reward-grant).
        gameDataTrnxId:
          grant.item?.status === RewardGrantItemStatus.GRANTED
            ? grant.grantId
            : null,
        rewardGrantId: grant.grantId,
        itemCode: grant.item?.itemCode ?? null,
        rcGranted: grant.rc?.granted ?? null,
        acked: false,
      })),
    );

    const last = fresh[fresh.length - 1];
    const levelPopUp: Partial<LevelProgressPopUp> = {
      current_level: last.level,
      assetType: last.item?.assetType
        ? (last.item.assetType as AssetType)
        : undefined,
      assetId: last.item?.assetId ?? undefined,
      amt_text: '+1',
      item_code: last.item?.itemCode,
      rc: last.rc?.granted ?? undefined,
      is_max_level: reached.level >= LEVEL_CAP,
    };

    return {
      user,
      levelPopUp: removeUndefined<Partial<LevelProgressPopUp>>(levelPopUp),
    };
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.levelProgressRepo.findForExport(userId);
  }
}
