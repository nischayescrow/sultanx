import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AchmtProgressRepository } from './repositories/achievement-progress.repository';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementService } from '../achievement/achievement.service';
import { UserService } from '../user/user.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import {
  CompletedAchmDoc,
  TaskProgressUpdate,
  UserAchievementTierType,
  UserAchievementsModeType,
} from './types/achievement-progress.type';
import {
  AchievementProgress,
  AchievementTaskProgress,
  createEmptyAchievementTasks,
} from './schemas/achievement-progress.schema';
import { MatchPlayerDataDocument } from '../match-player-data/schemas/match-players-data.schema';
import { MatchHistoryService } from '../match-history/match-history.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { RemoteConfigService } from '../config/config.service';
import { ACH_TIER_NAMES } from '../config/keys/ach-defs.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  ACHIEVEMENT_MODE_ORDER,
  ACHIEVEMENT_TASK_ORDER_BY_MODE,
  AchievementTaskKey,
} from '../achievement/types/achievement.type';
import { Achievement } from '../achievement/schemas/achievement.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { AssetDataService } from '../assetData/assetData.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { GameDataTrxnCreatePayload } from '../game-data-transaction/dto/game-data-transaction.dto';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { QueueService } from '../queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';
import { AchievementProgressTrxnService } from '../achievement-progress-trxn/achievement-progress-trxn.service';
import { CreateAchievementProgressTrxn } from '../achievement-progress-trxn/types/achievement-progress-trxn.type';
import { Types, UpdateQuery } from 'mongoose';
import { Language } from '../game-setting/schemas/game-setting.schema';

/** One server-settled match as the achievement counters see it (G01). */
export type ServerMatchCount =
  | {
      mode: 'drift_duel' | 'elimination';
      won: boolean;
      draw: boolean;
      position: number | null;
    }
  | {
      /**
       * Public Drift Club (G04): drift points of a room visit (ACH-007),
       * Micro Challenges won (ACH-006), photos saved (ACH-005).
       */
      mode: 'drift_club';
      driftPoints?: number;
      challengesWon?: number;
      photoSnaps?: number;
    };

@Injectable()
export class AchievementProgressService {
  private readonly logger = new Logger(AchievementProgressService.name);

  constructor(
    private readonly achmtProgressRepo: AchmtProgressRepository,
    private readonly achmtService: AchievementService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gamemodeService: GamemodeService,
    @Inject(forwardRef(() => MatchHistoryService))
    private readonly matchHistoryService: MatchHistoryService,
    private readonly assetDataService: AssetDataService,
    private readonly gameDataService: GameDataService,
    private readonly gameSettService: GameSettingService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => GameDataTrxnService))
    private readonly gameDataTrxnService: GameDataTrxnService,
    private readonly queueService: QueueService,
    private readonly achievementProgressTrxnService: AchievementProgressTrxnService,
    @Optional()
    private readonly config?: RemoteConfigService,
  ) {}

  /**
   * Internal: user cache key, `achievement-progress:user:{id}:lang:{lang}:…`,
   * so the admin's per-user clear (`achievement-progress:user:{id}:lang:*`)
   * still finds it. The suffix carries the view version (v2: M14 added achId /
   * titleId / tierName / rc) and the active `ach_defs` / `economy` config
   * versions: a config change (title ids, tier RC) gives a new key, so the old
   * view is never read again and expires on its TTL.
   */
  private userCacheKey(
    userId: string,
    lang: string,
    cfg: { achDefs: string; economy: string },
  ) {
    return `achievement-progress:user:${userId}:lang:${lang}:v2:a${cfg.achDefs}:e${cfg.economy}`;
  }

  /** Active `ach_defs` / `economy` (payload + version for the cache key). */
  private async viewConfig() {
    const read = async <K extends 'ach_defs' | 'economy'>(key: K) => {
      if (!this.config) return { version: '0', payload: null };
      try {
        const active = await this.config.getActive(key);
        return { version: String(active.version), payload: active.payload };
      } catch {
        return { version: 'x', payload: null };
      }
    };
    const [achDefs, economy] = await Promise.all([
      read('ach_defs'),
      read('economy'),
    ]);
    return {
      achDefs: achDefs.payload,
      economy: economy.payload,
      versions: { achDefs: achDefs.version, economy: economy.version },
    };
  }

  /**
   * Map GameMode Mongo id → identity for achievement modes.
   * Redis identity map first; Mongo only on cache miss.
   */
  private async getModeIdToIdentity(): Promise<Map<string, string>> {
    const needed = new Set<string>(ACHIEVEMENT_MODE_ORDER);
    const modeIdToIdentity = await this.gamemodeService.getIdToIdentityMap();

    for (const [id, identity] of modeIdToIdentity) {
      if (needed.has(identity)) {
        needed.delete(identity);
      }
    }

    if (needed.size) {
      const missing = await this.gamemodeService.getIdsByIdentities([
        ...needed,
      ]);

      for (const [identity, id] of missing) {
        modeIdToIdentity.set(id, identity);
      }
    }

    return modeIdToIdentity;
  }

  /** Resolve reward display fields: Redis MGET GameData + AssetData, Mongo fallback. */
  private async resolveRewardsByRewardIds(
    rewardIds: string[],
    lang: Language,
  ): Promise<
    Map<string, { assetName: string; assetId: number; assetType: AssetType }>
  > {
    const result = new Map<
      string,
      { assetName: string; assetId: number; assetType: AssetType }
    >();
    if (!rewardIds.length) return result;

    const uniqueIds = [...new Set(rewardIds.filter(Boolean))];
    const gameDataById = await this.gameDataService.findManyByIds(uniqueIds);

    const assetRefIds = [
      ...new Set(
        [...gameDataById.values()]
          .map((g) => (g.assetRefId ? String(g.assetRefId) : ''))
          .filter(Boolean),
      ),
    ];

    const assetsByMongoId = await this.assetDataService.fetchAssetsByMongoIds(
      assetRefIds,
      lang,
    );

    for (const rewardId of uniqueIds) {
      const gameData = gameDataById.get(rewardId);
      if (!gameData?.assetRefId) continue;

      const asset = assetsByMongoId.get(String(gameData.assetRefId));
      if (!asset) continue;

      result.set(rewardId, {
        assetName: asset.assetName ?? '',
        assetId: asset.assetId,
        assetType: asset.assetType,
      });
    }

    return result;
  }

  /** Clears Redis cache keys after catalog or config changes. */
  private async invalidateUserCache(userId: string) {
    const [userLang, cfg] = await Promise.all([
      this.gameSettService.getUserLang(userId),
      this.viewConfig(),
    ]);

    await Promise.all([
      this.redisService.del(`achievement-progress:userId:${userId}`),
      this.redisService.del(this.userCacheKey(userId, userLang, cfg.versions)),
    ]);
  }

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress> }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `achievement-progress:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<AchievementProgress> =
            JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findDoc = await this.achmtProgressRepo.findById(id, projection);

      if (!projection) {
        await this.redisService.set(`achievement-progress:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists progress/history rows for one user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress> | null }> {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `achievement-progress:userId:${userId}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<AchievementProgress> =
            JSON.parse(getDataFromRedis);
          return { data };
        }
      }

      const findDoc = await this.achmtProgressRepo.findByUserId(
        userId,
        projection,
      );

      if (findDoc && !projection) {
        await this.redisService.set(
          `achievement-progress:userId:${userId}`,
          findDoc,
        );
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Get User Achmts for API or internal callers. */
  async getUserAchmts(
    userId: string,
  ): Promise<{ data: UserAchievementsModeType[] }> {
    try {
      const [userLang, cfg] = await Promise.all([
        this.gameSettService.getUserLang(userId),
        this.viewConfig(),
      ]);

      const cacheKey = this.userCacheKey(userId, userLang, cfg.versions);

      const getDataFromRedis = await this.redisService.get(cacheKey);
      if (getDataFromRedis) {
        return { data: JSON.parse(getDataFromRedis) };
      }

      const { achDefs, economy } = cfg;
      
      const [catalog, progressResult, modeIdToIdentity] = await Promise.all([
        this.achmtService.findAll(),
        this.findByUserId(userId),
        this.getModeIdToIdentity(),
      ]);

      const defByTask = new Map(
        (achDefs?.achievements ?? []).map((d) => [String(d.task_key), d]),
      );

      const tierRc = economy?.ach_tier_rc ?? 0;

      let progress = progressResult.data;
      if (!progress) {
        progress = await this.createUserAchievements(userId);
      }

      const rewardIds = catalog.data.flatMap((family) =>
        family.tiers.map((t) => String(t.rewardId)),
      );

      const rewardsByRewardId = await this.resolveRewardsByRewardIds(
        rewardIds,
        userLang,
      );

      const catalogByTask = new Map(
        catalog.data.map((c) => [c.taskKey, c] as const),
      );

      const data: UserAchievementsModeType[] = [];

      for (const modeIdentity of ACHIEVEMENT_MODE_ORDER) {
        const taskKeys = ACHIEVEMENT_TASK_ORDER_BY_MODE[modeIdentity];
        const tasks: UserAchievementsModeType['tasks'] = [];

        for (const taskKey of taskKeys) {
          const family = catalogByTask.get(taskKey);
          if (!family) continue;

          const familyModeId = String(family.gameMode);
          if (modeIdToIdentity.get(familyModeId) !== modeIdentity) continue;

          const taskProgress = progress.tasks?.[taskKey] ?? {
            value: 0,
            unlockedTiers: [],
            unlockedAt: {},
          };

          const value = taskProgress.value ?? 0;
          const unlocked = new Set(taskProgress.unlockedTiers ?? []);

          const achievements: UserAchievementTierType[] = family.tiers
            .slice()
            .sort((a, b) => a.tier - b.tier)
            .map((tier) => {
              // BF49 (QA TC-897): the tier thresholds come from `ach_defs`
              // (the config the grants use, ADM-46); the legacy catalog only
              // when no def lists this task
              const required =
                defByTask.get(String(taskKey))?.thresholds[tier.tier - 1] ??
                tier.requiredAmount;
              const isCompleted =
                unlocked.has(tier.tier) || value >= required;
              const reward = rewardsByRewardId.get(String(tier.rewardId));

              // Completed tiers always report full progress. Streak tasks
              // (WIN_IN_ROW) reset `value` on loss while keeping unlockedTiers;
              // using raw value alone would show 0 on already-claimed tiers.
              const progress = isCompleted
                ? required
                : Math.min(value, required);

              return {
                requiredTask: this.localService.translate(
                  tier.requiredTask,
                  userLang,
                ),
                tier: tier.tier,
                assetName: reward?.assetName ?? '',
                assetId: reward?.assetId ?? 0,
                progress,
                requireAmount: required,
                isCompleted,
                isNextReward: false,
                tierName: ACH_TIER_NAMES[tier.tier - 1] ?? '',
                titleId:
                  defByTask.get(String(taskKey))?.titles[tier.tier - 1] ?? null,
                rc: tierRc,
              };
            });

          const next = achievements.find((a) => !a.isCompleted);
          if (next) next.isNextReward = true;

          tasks.push({
            taskKey,
            name: this.localService.translate(family.name, userLang),
            achievements,
            achId: defByTask.get(String(taskKey))?.id ?? null,
          });
        }

        if (tasks.length) {
          data.push({ gameModeIdentity: modeIdentity, tasks });
        }
      }

      await this.redisService.set(cacheKey, data);
      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async create(createAchmtProgressDto: CreateAchmtProgressDto) {
    try {
      return await this.achmtProgressRepo.create(createAchmtProgressDto);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Persists a new document from the DTO payload. */
  async createUserAchievements(userId: string) {
    const existing = await this.achmtProgressRepo.findByUserId(userId);
    if (existing) {
      return existing;
    }

    const created = await this.achmtProgressRepo.create({
      userId,
      tasks: createEmptyAchievementTasks(),
    });
    return created.toObject();
  }

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateAchmtProgressDto: UpdateAchmtProgressDto) {
    try {
      const findAchmtProgress = await this.findById(id);
      const updated = await this.achmtProgressRepo.update(
        id,
        updateAchmtProgressDto,
      );

      await this.invalidateUserCache(String(findAchmtProgress.data.userId));
      await this.redisService.del(`achievement-progress:${id}`);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteById(id: string) {
    try {
      const [findAchmtProgress, deleted] = await Promise.all([
        this.findById(id),
        this.achmtProgressRepo.delete(id),
      ]);

      await this.invalidateUserCache(String(findAchmtProgress.data.userId));
      await this.redisService.del(`achievement-progress:${id}`);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
  async deleteByUserId(user_id: string): Promise<{ status: boolean }> {
    try {
      await this.achmtProgressRepo.deleteByUserId(user_id);
      await this.invalidateUserCache(user_id);
      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Wipes legacy per-tier progress rows and creates one empty doc per user.
   * Run after catalog seed / schema cutover.
   */
  async seedAchievement() {
    const findUsers = await this.userService.findAll({ _id: 1 });
    if (!findUsers?.length) {
      return { ok: true, created: 0, deletedLegacy: true };
    }

    // Drop entire collection contents (old 35–40 docs/user + any new docs).
    await Promise.all(
      findUsers.map((usr) =>
        this.achmtProgressRepo.deleteByUserId(String(usr._id)),
      ),
    );

    let created = 0;
    await Promise.all(
      findUsers.map(async (usr) => {
        await this.achmtProgressRepo.create({
          userId: String(usr._id),
          tasks: createEmptyAchievementTasks(),
        });
        created++;
        await this.invalidateUserCache(String(usr._id));
      }),
    );

    return { ok: true, created, deletedLegacy: true };
  }

  // ─── Per-task update methods ───────────────────────────────────────────

  async updateWinDuels(): Promise<TaskProgressUpdate | null> {
    return { taskKey: AchievementTaskKey.WIN_DUELS, op: 'inc', delta: 1 };
  }

  /** Applies a partial update and returns the saved document. */
  async updateWinInRow(
    won: boolean,
    previousStreak: number,
  ): Promise<TaskProgressUpdate> {
    return {
      taskKey: AchievementTaskKey.WIN_IN_ROW,
      op: 'set',
      value: won ? previousStreak + 1 : 0,
    };
  }

  /** Applies a partial update and returns the saved document. */
  async updateWinElimination(): Promise<TaskProgressUpdate | null> {
    return {
      taskKey: AchievementTaskKey.WIN_ELIMINATION,
      op: 'inc',
      delta: 1,
    };
  }

  /** Applies a partial update and returns the saved document. */
  async updateStayTop2(): Promise<TaskProgressUpdate | null> {
    return { taskKey: AchievementTaskKey.STAY_TOP_2, op: 'inc', delta: 1 };
  }

  /** Applies a partial update and returns the saved document. */
  async updatePhotoSnaps(): Promise<TaskProgressUpdate | null> {
    return { taskKey: AchievementTaskKey.PHOTO_SNAPS, op: 'inc', delta: 1 };
  }

  /** Applies a partial update and returns the saved document. */
  async updateWinMicroChallenges(
    count: number,
  ): Promise<TaskProgressUpdate | null> {
    if (count <= 0) return null;
    return {
      taskKey: AchievementTaskKey.WIN_MICRO_CHALLENGES,
      op: 'inc',
      delta: count,
    };
  }

  /** Applies a partial update and returns the saved document. */
  async updateDriftPoints(score: number): Promise<TaskProgressUpdate | null> {
    if (score <= 0) return null;
    return {
      taskKey: AchievementTaskKey.DRIFT_POINTS,
      op: 'inc',
      delta: score,
    };
  }

  /** Pure helper assembling input for downstream services. */
  private buildMongoUpdate(
    updates: TaskProgressUpdate[],
  ): UpdateQuery<AchievementProgress> {
    const $inc: Record<string, number> = {};
    const $set: Record<string, number | Date> = {
      updatedAt: new Date(),
    };

    for (const u of updates) {
      if (u.op === 'inc') {
        $inc[`tasks.${u.taskKey}.value`] = u.delta;
      } else {
        $set[`tasks.${u.taskKey}.value`] = u.value;
      }
    }

    const update: UpdateQuery<AchievementProgress> = { $set };
    if (Object.keys($inc).length) update.$inc = $inc;
    return update;
  }

  /** Internal: compute new value. */
  private computeNewValue(before: number, update: TaskProgressUpdate): number {
    if (update.op === 'inc') return before + update.delta;
    return update.value;
  }

  /** Internal: newly unlocked tiers. */
  private newlyUnlockedTiers(
    family: MongoEntity<Achievement>,
    beforeValue: number,
    afterValue: number,
    alreadyUnlocked: number[],
  ): typeof family.tiers {
    const unlocked = new Set(alreadyUnlocked);
    return family.tiers.filter(
      (t) =>
        !unlocked.has(t.tier) &&
        beforeValue < t.requiredAmount &&
        afterValue >= t.requiredAmount,
    );
  }

  /** Runs domain rules and persists resulting state. */
  private async applyProgressUpdates(
    userId: string,
    updates: TaskProgressUpdate[],
    userLang: Language,
    matchId?: string,
  ): Promise<CompletedAchmDoc[]> {
    if (!updates.length) return [];

    let before = await this.achmtProgressRepo.findOneAndUpdateByUserId(
      userId,
      this.buildMongoUpdate(updates),
    );

    if (!before) {
      await this.createUserAchievements(userId);
      before = await this.achmtProgressRepo.findOneAndUpdateByUserId(
        userId,
        this.buildMongoUpdate(updates),
      );
      if (!before) {
        throw new NotFoundException('Achievement progress do not found!');
      }
    }

    const catalog = await this.achmtService.findAll();
    const catalogByTask = new Map(
      catalog.data.map((c) => [c.taskKey, c] as const),
    );

    type UnlockBucket = {
      family: MongoEntity<Achievement>;
      tiers: (typeof catalog.data)[0]['tiers'];
      progressValue: number;
    };
    const unlockByTask = new Map<AchievementTaskKey, UnlockBucket>();

    for (const update of updates) {
      const family = catalogByTask.get(update.taskKey);
      if (!family) continue;

      const taskBefore = before.tasks?.[update.taskKey] ?? {
        value: 0,
        unlockedTiers: [],
        unlockedAt: {},
      };
      const beforeValue = taskBefore.value ?? 0;
      const afterValue = this.computeNewValue(beforeValue, update);
      const newTiers = this.newlyUnlockedTiers(
        family,
        beforeValue,
        afterValue,
        taskBefore.unlockedTiers ?? [],
      );

      if (!newTiers.length) continue;

      const existing = unlockByTask.get(update.taskKey);
      if (existing) {
        existing.tiers.push(...newTiers);
        existing.progressValue = afterValue;
      } else {
        unlockByTask.set(update.taskKey, {
          family,
          tiers: [...newTiers],
          progressValue: afterValue,
        });
      }
    }

    if (!unlockByTask.size) {
      await this.invalidateUserCache(userId);
      return [];
    }

    const rewardIds = [...unlockByTask.values()].flatMap((b) =>
      b.tiers.map((t) => String(t.rewardId)),
    );
    const uniqueRewardIds = [...new Set(rewardIds)];
    const [rewardsByRewardId, fullRewards] = await Promise.all([
      this.resolveRewardsByRewardIds(uniqueRewardIds, userLang),
      this.gameDataService.getGameAndAssetFullDocs(uniqueRewardIds),
    ]);
    const fullByRewardId = new Map(
      uniqueRewardIds.map((id, i) => [id, fullRewards[i]] as const),
    );

    const completed: CompletedAchmDoc[] = [];
    const ledgerRows: CreateAchievementProgressTrxn[] = [];
    const $addToSet: Record<string, { $each: number[] }> = {};
    const $set: Record<string, Date> = {};
    const trxns: GameDataTrxnCreatePayload[] = [];
    const unlockedAt = new Date();

    for (const [taskKey, bucket] of unlockByTask) {
      const tierNums = bucket.tiers.map((t) => t.tier);
      $addToSet[`tasks.${taskKey}.unlockedTiers`] = { $each: tierNums };

      for (const tier of bucket.tiers) {
        $set[`tasks.${taskKey}.unlockedAt.${tier.tier}`] = unlockedAt;

        const rewardId = String(tier.rewardId);
        const reward = rewardsByRewardId.get(rewardId);
        const getData = fullByRewardId.get(rewardId);
        let gameDataTrnxId: string | null = null;

        completed.push({
          taskKey: bucket.family.taskKey,
          achm_name: this.localService.translate(bucket.family.name, userLang),
          requiredTask: this.localService.translate(
            tier.requiredTask,
            userLang,
          ),
          tier: tier.tier,
          requireAmount: tier.requiredAmount,
          assetName: reward?.assetName ?? '',
          assetId: reward?.assetId ?? 0,
          assetType: reward?.assetType ?? AssetType.PLAYER_TITLE,
        });

        if (getData) {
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
          gameDataTrnxId = String(trxnId);
        }

        ledgerRows.push({
          userId,
          taskKey,
          tier: tier.tier,
          requiredAmount: tier.requiredAmount,
          progressValue: bucket.progressValue,
          rewardId,
          gameDataTrnxId,
          matchId: matchId ?? null,
          unlockedAt,
          acked: false,
        });
      }
    }

    await Promise.all([
      this.achmtProgressRepo.findOneAndUpdateByUserId(userId, {
        $addToSet,
        $set,
      }),
      this.gameDataTrxnService.grantInventoryCredits(trxns),
      this.achievementProgressTrxnService.createMany(ledgerRows),
    ]);

    await this.invalidateUserCache(userId);
    await this.enqueueAchievementRewardTrxns(userId, trxns);
    return completed;
  }

  /** Queues async work for inventory/audit processing. */
  private async enqueueAchievementRewardTrxns(
    userId: string,
    trxns: GameDataTrxnCreatePayload[],
  ): Promise<void> {
    if (!trxns.length) return;

    const jobId = `achm-rewards-${userId}-${trxns[0]?._id}-${trxns.length}`;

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
      console.error(
        'enqueueAchievementRewardTrxns failed, inserting audit trxns inline',
        error,
      );
      await this.gameDataTrxnService.createAuditOnlyMany(trxns);
    }
  }

  /** Applies a partial update and returns the saved document. */
  /**
   * Server settlement (G01): counts one match toward the lifetime totals of
   * the `ach_defs` achievements and returns each touched counter's value
   * after the match. Tier rewards come from `AchievementRewardService`
   * (MF5), not from the legacy catalog. The caller applies the counting
   * scope (Achievements R3/R6: Auto Rooms + public Drift Club only).
   */
  async recordServerMatch(
    userId: string,
    match: ServerMatchCount,
  ): Promise<Partial<Record<AchievementTaskKey, number>>> {
    const detail = await this.recordServerMatchDetailed(userId, match);
    const out: Partial<Record<AchievementTaskKey, number>> = {};
    for (const [key, v] of Object.entries(detail)) {
      out[key as AchievementTaskKey] = v.after;
    }
    return out;
  }

  /**
   * Same as `recordServerMatch`, plus each touched counter's value before
   * the match (G06 post-match Achievements step, PST-22 / PST-19).
   */
  async recordServerMatchDetailed(
    userId: string,
    match: ServerMatchCount,
  ): Promise<
    Partial<Record<AchievementTaskKey, { before: number; after: number }>>
  > {
    const before = (await this.findByUserId(userId)).data;
    const prevStreak =
      before?.tasks?.[AchievementTaskKey.WIN_IN_ROW]?.value ?? 0;
    const updates: (TaskProgressUpdate | null)[] = [];
    if (match.mode === 'drift_club') {
      updates.push(await this.updateDriftPoints(match.driftPoints ?? 0));
      updates.push(
        await this.updateWinMicroChallenges(match.challengesWon ?? 0),
      );
      if ((match.photoSnaps ?? 0) > 0) {
        updates.push({
          taskKey: AchievementTaskKey.PHOTO_SNAPS,
          op: 'inc',
          delta: match.photoSnaps!,
        });
      }
    } else if (match.mode === 'drift_duel') {
      if (match.won) updates.push(await this.updateWinDuels());
      // ACH-002 Win in a row: a draw keeps the run (Rank Algorithm #28).
      if (!match.draw) {
        updates.push(await this.updateWinInRow(match.won, prevStreak));
      }
    } else {
      if (match.won) updates.push(await this.updateWinElimination());
      // ACH-004 Finish top 2 (a draw places everyone 1st).
      if (match.position !== null && match.position <= 2) {
        updates.push(await this.updateStayTop2());
      }
    }
    const applied = updates.filter((u): u is TaskProgressUpdate => !!u);
    if (applied.length === 0) return {};

    let prev = await this.achmtProgressRepo.findOneAndUpdateByUserId(
      userId,
      this.buildMongoUpdate(applied),
    );
    if (!prev) {
      await this.createUserAchievements(userId);
      prev = await this.achmtProgressRepo.findOneAndUpdateByUserId(
        userId,
        this.buildMongoUpdate(applied),
      );
    }
    const detail: Partial<
      Record<AchievementTaskKey, { before: number; after: number }>
    > = {};
    for (const u of applied) {
      const beforeValue = prev?.tasks?.[u.taskKey]?.value ?? 0;
      detail[u.taskKey] = {
        before: beforeValue,
        after: this.computeNewValue(beforeValue, u),
      };
    }
    await this.keepEarnedTiers(userId, prev, detail).catch((err) =>
      this.logger.warn(
        `achievement tiers not stored for ${userId}: ${String(err)}`,
      ),
    );
    await this.invalidateUserCache(userId);
    return detail;
  }

  /**
   * BF53 · TC-277: a tier reached in a match stays earned (Achievements:
   * titles are kept for life). The server-settled path only `$set`s the
   * counter, and ACH-002 Win in a row drops to 0 on a loss, so without the
   * tier written to `unlockedTiers` the view showed Bronze 0 / 2 again.
   * Tier thresholds come from `ach_defs`, as the grants use them.
   */
  private async keepEarnedTiers(
    userId: string,
    prev: { tasks?: Record<string, { unlockedTiers?: number[] }> } | null,
    detail: Partial<
      Record<AchievementTaskKey, { before: number; after: number }>
    >,
  ) {
    const { achDefs } = await this.viewConfig();
    const defs = achDefs?.achievements ?? [];
    const $addToSet: Record<string, { $each: number[] }> = {};
    const $set: Record<string, Date> = {};
    const now = new Date();
    for (const [key, d] of Object.entries(detail)) {
      const def = defs.find((x) => String(x.task_key) === key);
      if (!def || !d) continue;
      const had = new Set(prev?.tasks?.[key]?.unlockedTiers ?? []);
      const reached = def.thresholds
        .map((threshold, i) => ({ tier: i + 1, threshold }))
        .filter((t) => d.after >= t.threshold && !had.has(t.tier))
        .map((t) => t.tier);
      if (!reached.length) continue;
      $addToSet[`tasks.${key}.unlockedTiers`] = { $each: reached };
      for (const tier of reached) {
        $set[`tasks.${key}.unlockedAt.${tier}`] = now;
      }
    }
    if (!Object.keys($addToSet).length) return;
    await this.achmtProgressRepo.findOneAndUpdateByUserId(userId, {
      $addToSet,
      $set,
    });
  }

  async updateAchievement(
    matchData: MatchPlayerDataDocument,
    opts?: {
      gameModeId?: string;
      userLang?: Language;
      gameModeIdentity?: string;
    },
  ): Promise<{
    userAchieved: CompletedAchmDoc[];
  }> {
    const userId = String(matchData.userId);

    const [userLang, modeId, progressResult] = await Promise.all([
      opts?.userLang !== undefined
        ? Promise.resolve(opts.userLang)
        : this.gameSettService.getUserLang(userId),
      opts?.gameModeId
        ? Promise.resolve(opts.gameModeId)
        : this.matchHistoryService
            .findById(String(matchData.matchId), { gameMode: 1 })
            .then((match) => String(match.gameMode)),
      this.findByUserId(userId),
    ]);

    if (!progressResult.data) {
      await this.createUserAchievements(userId);
    }

    const identity =
      opts?.gameModeIdentity ??
      (await this.gamemodeService.getIdentityById(modeId));
    const updates: TaskProgressUpdate[] = [];

    // Drift Dual
    if (identity === 'DriftDual') {
      const won = matchData.position === 1 && matchData.dnfReason === 0;
      if (won) {
        const duel = await this.updateWinDuels();
        if (duel) updates.push(duel);
      }
      // ACH-002 Win in a row is retired on this legacy client-settle path
      // (MF10): it cannot tell a draw (which keeps the run) from a loss.
      // Server settlement (`recordServerMatchDetailed`) owns the streak.
    }

    // Elimination
    if (identity === 'Eliminate') {
      if (matchData.position === 1 && matchData.dnfReason === 0) {
        const elim = await this.updateWinElimination();
        if (elim) updates.push(elim);
      }
      if (matchData.stayTop2) {
        const top2 = await this.updateStayTop2();
        if (top2) updates.push(top2);
      }
    }

    // Free to Play
    if (identity === 'FreeToPlay') {
      if (matchData.photoSnaps) {
        const snaps = await this.updatePhotoSnaps();
        if (snaps) updates.push(snaps);
      }
      const microChlCount = Array.isArray(matchData.microChlWon)
        ? matchData.microChlWon.filter((chl) => chl.challenge_position === 1)
            .length
        : Number(matchData.microChlWon) || 0;
      if (microChlCount > 0) {
        const micro = await this.updateWinMicroChallenges(microChlCount);
        if (micro) updates.push(micro);
      }
      if (matchData.driftScore > 0) {
        const drift = await this.updateDriftPoints(matchData.driftScore);
        if (drift) updates.push(drift);
      }
    }

    const userAchieved = await this.applyProgressUpdates(
      userId,
      updates,
      userLang,
      String(matchData.matchId),
    );

    return { userAchieved };
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.achmtProgressRepo.findForExport(userId);
  }
}
