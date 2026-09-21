import {
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { MissionService } from './mission.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { SeasonService } from '../season/season.service';
import { GameDataService } from '../gameData/gameData.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MissionProgressTransactionService } from '../mission-progress-transactions/mission-progress-transaction.service';
import { UserService } from '../user/user.service';
import { Mission } from './schemas/mission.schema';
import { MongoEntity } from '@/types/common.type';
import { MissionProgressStatus, MissionType } from './types/mission.type';
import {
  MissionBoardItem,
  MissionBoardResponse,
  MissionBoardReward,
} from './types/mission-board.type';
import { computeSeasonMissionWindow } from './mission-window.util';
import { MissionProgressItemDto } from '../mission-progress/dto/mission-progress.dto';
import { Types } from 'mongoose';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedText } from '../localization/schema/localizedText.schema';

function normalizeMongoId(id: unknown): string {
  if (id == null) return '';
  if (typeof id === 'string') return id;
  if (typeof id === 'object') {
    const anyId = id as { $oid?: string; toHexString?: () => string };
    if (typeof anyId.$oid === 'string') return anyId.$oid;
    if (typeof anyId.toHexString === 'function') return anyId.toHexString();
  }
  return String(id);
}

@Injectable()
export class MissionBoardService {
  constructor(
    private readonly missionService: MissionService,
    private readonly progressService: MissionProgressService,
    private readonly seasonService: SeasonService,
    private readonly gameDataService: GameDataService,
    private readonly localizationService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => MissionProgressTransactionService))
    private readonly trxnService: MissionProgressTransactionService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /**
   * Board for the authenticated player.
   * Catalog is active-only (`isActive: true`); deleted / inactive missions are
   * never listed. User progress for those missions is kept in Mongo and restored
   * when admin reactivates the mission.
   */
  async getBoard(userId: string): Promise<MissionBoardResponse> {
    const season = await this.seasonService.requireActiveSeason();
    const { currentDay, currentWeek } = computeSeasonMissionWindow(season);
    const lang = await this.gameSettingService.getUserLang(userId);

    const { progress, catalog } = await this.syncActiveWindow(
      userId,
      season.seasonId,
      currentDay,
      currentWeek,
    );

    const progressByMissionId = new Map(
      (progress.progress ?? []).map((p) => [p.missionId, p]),
    );

    const windowMissions = catalog.filter((m) =>
      this.isInCurrentWindow(m, currentDay, currentWeek),
    );

    const rewardCache = new Map<string, MissionBoardReward>();

    const items: Array<MissionBoardItem & { type: MissionType }> = [];
    for (const mission of windowMissions) {
      const item = progressByMissionId.get(mission.missionId);
      const status = item?.status ?? MissionProgressStatus.ACTIVE;
      if (
        status === MissionProgressStatus.EXPIRED ||
        status === MissionProgressStatus.LOCKED
      ) {
        continue;
      }

      const rewardId = String(mission.rewardId);

      if (!rewardCache.has(rewardId)) {
        rewardCache.set(rewardId, await this.resolveReward(rewardId, lang));
      }

      const reward = rewardCache.get(rewardId)!;

      items.push({
        missionId: mission.missionId,
        type: mission.type,
        target: mission.target,
        count: item?.count ?? 0,
        missionText: this.localizationService.translate(
          mission.missionText,
          lang,
        ),
        status,
        assetName:
          reward.quantity > 1
            ? reward.quantity + ' ' + reward.assetName
            : reward.assetName,
        assetId: reward.assetId,
        assetType: reward.assetType,
      });
    }

    return {
      daily: items
        .filter((i) => i.type === MissionType.DAILY)
        .map(({ type: _type, ...row }) => row),
      weekly: items
        .filter((i) => i.type === MissionType.WEEKLY)
        .map(({ type: _type, ...row }) => row),
    };
  }

  /** Marks reward claimed and grants inventory when eligible. */
  async claimMission(userId: string, missionId: number) {
    const season = await this.seasonService.requireActiveSeason();
    return this.trxnService.claimReward({
      userId,
      seasonId: season.seasonId,
      missionId,
    });
  }

  /**
   * Creates mission-progress for a user on the active season with all catalog
   * missions at count/stateCount 0. No-op if doc already exists.
   */
  async ensureForUser(userId: string) {
    const season = await this.seasonService.requireActiveSeason();
    await this.missionService.invalidateCatalogCaches(season.seasonId);

    const existing = await this.progressService.findByUserAndSeasonOrNull(
      userId,
      season.seasonId,
    );
    if (existing && (existing.progress?.length ?? 0) > 0) {
      return existing;
    }

    const { data: catalog } = await this.missionService.findBySeasonId(
      season.seasonId,
    );

    const progress: MissionProgressItemDto[] = catalog.map((m) => ({
      missionId: m.missionId,
      type: m.type,
      count: 0,
      stateCount: 0,
      status: MissionProgressStatus.ACTIVE,
    }));

    if (existing && normalizeMongoId(existing._id)) {
      return this.progressService.replaceProgress(
        /** Normalize Mongo Id. */
        normalizeMongoId(existing._id),
        progress,
      );
    }

    return this.progressService.create({
      userId,
      seasonId: season.seasonId,
      progress,
    });
  }

  /** Test/admin seed: create zeroed mission-progress for every user missing one. */
  async seedAllUsersProgress() {
    const season = await this.seasonService.requireActiveSeason();
    // Missions are often imported via Compass — bust stale empty catalog cache.
    await this.missionService.invalidateCatalogCaches(season.seasonId);

    const { currentDay, currentWeek } = computeSeasonMissionWindow(season);
    const [users, existingUserIds, { data: catalog }] = await Promise.all([
      this.userService.findAll({ _id: 1 }),
      this.progressService.findExistingUserIdsForSeason(season.seasonId),
      this.missionService.findBySeasonId(season.seasonId),
    ]);

    const progressTemplate: MissionProgressItemDto[] = catalog.map((m) => ({
      missionId: m.missionId,
      type: m.type,
      count: 0,
      stateCount: 0,
      status: MissionProgressStatus.ACTIVE,
    }));

    const toCreate: Array<{
      userId: string;
      seasonId: number;
      progress: MissionProgressItemDto[];
    }> = [];
    let backfilled = 0;

    for (const usr of users) {
      const userId = String(usr._id);
      if (!existingUserIds.has(userId)) {
        toCreate.push({
          userId,
          seasonId: season.seasonId,
          progress: progressTemplate,
        });
        continue;
      }
    }

    // Users seeded earlier with empty progress[] need catalog rows backfilled.
    if (catalog.length > 0) {
      for (const usr of users) {
        const userId = String(usr._id);
        if (!existingUserIds.has(userId)) continue;
        const doc = await this.progressService.findByUserAndSeasonOrNull(
          userId,
          season.seasonId,
        );
        if (doc && (!doc.progress || doc.progress.length === 0)) {
          await this.progressService.replaceProgress(
            /** Normalize Mongo Id. */
            normalizeMongoId(doc._id),
            progressTemplate,
          );
          backfilled += 1;
        }
      }
    }

    const BATCH = 100;
    let created = 0;
    for (let i = 0; i < toCreate.length; i += BATCH) {
      const chunk = toCreate.slice(i, i + BATCH);
      const result = await this.progressService.createManyForSeed(chunk);
      created += result.inserted;
    }

    const inWindowDaily = catalog.filter(
      (m) =>
        m.type === MissionType.DAILY &&
        this.isInCurrentWindow(m, currentDay, currentWeek),
    ).length;
    const inWindowWeekly = catalog.filter(
      (m) =>
        m.type === MissionType.WEEKLY &&
        this.isInCurrentWindow(m, currentDay, currentWeek),
    ).length;

    return {
      ok: true,
      seasonId: season.seasonId,
      seasonStartDate: season.startDate,
      currentDay,
      currentWeek,
      missionCount: catalog.length,
      inWindowDaily,
      inWindowWeekly,
      created,
      backfilled,
      skipped: users.length - toCreate.length - backfilled,
      totalUsers: users.length,
      note: 'Board shows DAILY where day===currentDay and WEEKLY where week===currentWeek. If inWindowDaily/Weekly are 0, set seasons.startDate so calendar day matches mission day/week (e.g. startDate = today for day 1).',
    };
  }

  /**
   * Ensures progress exists and activates current day/week missions.
   * Expires ACTIVE/COMPLETED items outside the current window.
   */
  async syncActiveWindow(
    userId: string,
    seasonId: number,
    currentDay: number,
    currentWeek: number,
  ): Promise<{
    progress: MongoEntity<{
      _id?: unknown;
      userId: unknown;
      seasonId: number;
      progress: Array<{
        missionId: number;
        type: MissionType;
        count: number;
        stateCount: number;
        status: MissionProgressStatus;
        claimedAt: Date | null;
        gameDataTrnxId: unknown;
      }>;
    }>;
    catalog: MongoEntity<Mission>[];
  }> {
    const { data: catalog } =
      await this.missionService.findBySeasonId(seasonId);

    let progressDoc = await this.progressService.findByUserAndSeasonOrNull(
      userId,
      seasonId,
    );

    if (!progressDoc) {
      const created = await this.progressService.create({
        userId,
        seasonId,
        progress: [],
      });
      progressDoc = created.toObject
        ? created.toObject({ depopulate: true })
        : (created as any);
    }

    const progressSnapshot = progressDoc!;

    const catalogById = new Map(catalog.map((m) => [m.missionId, m]));
    const existingById = new Map(
      (progressSnapshot.progress ?? []).map((p) => [p.missionId, p]),
    );

    const nextItems: MissionProgressItemDto[] = [];
    const touched = new Set<number>();

    for (const mission of catalog) {
      const inWindow = this.isInCurrentWindow(mission, currentDay, currentWeek);
      const existing = existingById.get(mission.missionId);

      if (inWindow) {
        touched.add(mission.missionId);
        if (!existing) {
          nextItems.push({
            missionId: mission.missionId,
            type: mission.type,
            count: 0,
            stateCount: 0,
            status: MissionProgressStatus.ACTIVE,
          });
          continue;
        }

        let status = existing.status;
        if (
          status === MissionProgressStatus.LOCKED ||
          status === MissionProgressStatus.EXPIRED
        ) {
          status = MissionProgressStatus.ACTIVE;
        }

        nextItems.push({
          missionId: existing.missionId,
          type: mission.type,
          count: existing.count ?? 0,
          stateCount: existing.stateCount ?? 0,
          status,
          claimedAt: existing.claimedAt ?? null,
          gameDataTrnxId: existing.gameDataTrnxId
            ? String(existing.gameDataTrnxId)
            : null,
        });
        continue;
      }

      if (existing) {
        touched.add(mission.missionId);
        let status = existing.status;
        if (
          status === MissionProgressStatus.ACTIVE ||
          status === MissionProgressStatus.COMPLETED
        ) {
          status = MissionProgressStatus.EXPIRED;
        }
        nextItems.push({
          missionId: existing.missionId,
          type: existing.type,
          count: existing.count ?? 0,
          stateCount: existing.stateCount ?? 0,
          status,
          claimedAt: existing.claimedAt ?? null,
          gameDataTrnxId: existing.gameDataTrnxId
            ? String(existing.gameDataTrnxId)
            : null,
        });
      }
    }

    // Keep orphan progress rows (mission deleted or inactive) as-is in Mongo.
    // They are omitted from board / progress API until the mission is active again.
    for (const existing of progressSnapshot.progress ?? []) {
      if (touched.has(existing.missionId)) continue;
      if (!catalogById.has(existing.missionId)) {
        nextItems.push({
          missionId: existing.missionId,
          type: existing.type,
          count: existing.count ?? 0,
          stateCount: existing.stateCount ?? 0,
          status: existing.status,
          claimedAt: existing.claimedAt ?? null,
          gameDataTrnxId: existing.gameDataTrnxId
            ? String(existing.gameDataTrnxId)
            : null,
        });
      }
    }

    if (!this.hasProgressChanged(progressSnapshot.progress ?? [], nextItems)) {
      return { progress: progressSnapshot as any, catalog };
    }

    const progressId = normalizeMongoId(progressSnapshot._id);
    if (!progressId || !Types.ObjectId.isValid(progressId)) {
      await this.progressService.invalidateUserSeasonCache(userId, seasonId);
      const fresh = await this.progressService.findByUserAndSeasonOrNull(
        userId,
        seasonId,
      );
      const freshId = normalizeMongoId(fresh?._id);
      if (!freshId || !Types.ObjectId.isValid(freshId)) {
        throw new NotFoundException(
          'Mission progress document id missing after seed; re-fetch failed',
        );
      }
      const updated = await this.progressService.replaceProgress(
        freshId,
        nextItems,
      );
      const progress = updated.toObject
        ? updated.toObject({ depopulate: true })
        : (updated as any);
      return { progress, catalog };
    }

    try {
      const updated = await this.progressService.replaceProgress(
        progressId,
        nextItems,
      );
      const progress = updated.toObject
        ? updated.toObject({ depopulate: true })
        : (updated as any);
      return { progress, catalog };
    } catch (error) {
      // Stale Redis _id after seed — drop cache and retry from Mongo.
      await this.progressService.invalidateUserSeasonCache(userId, seasonId);
      const fresh = await this.progressService.findByUserAndSeasonOrNull(
        userId,
        seasonId,
      );
      const freshId = normalizeMongoId(fresh?._id);
      if (!freshId || !Types.ObjectId.isValid(freshId)) {
        throw error;
      }
      const updated = await this.progressService.replaceProgress(
        freshId,
        nextItems,
      );
      const progress = updated.toObject
        ? updated.toObject({ depopulate: true })
        : (updated as any);
      return { progress, catalog };
    }
  }

  /** Returns whether has progress changed. */
  private hasProgressChanged(
    current: Array<{
      missionId: number;
      count?: number;
      stateCount?: number;
      status?: MissionProgressStatus;
    }>,
    next: MissionProgressItemDto[],
  ): boolean {
    if (current.length !== next.length) return true;
    const byId = new Map(current.map((p) => [p.missionId, p]));
    for (const item of next) {
      const prev = byId.get(item.missionId);
      if (!prev) return true;
      if ((prev.count ?? 0) !== (item.count ?? 0)) return true;
      if ((prev.stateCount ?? 0) !== (item.stateCount ?? 0)) return true;
      if (prev.status !== item.status) return true;
    }
    return false;
  }

  /** Returns whether is in current window. */
  isInCurrentWindow(
    mission: Pick<Mission, 'type' | 'day' | 'week'>,
    currentDay: number,
    currentWeek: number,
  ): boolean {
    if (mission.type === MissionType.DAILY) {
      return mission.day === currentDay;
    }
    if (mission.type === MissionType.WEEKLY) {
      return mission.week === currentWeek;
    }
    return false;
  }

  /** Resolve Reward. */
  async resolveReward(
    rewardId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<MissionBoardReward> {
    try {
      const full = await this.gameDataService.getGameAndAssetFullDoc(rewardId);
      const assetName = full.assetData?.assetName;
      const localizedName =
        typeof assetName === 'string'
          ? assetName
          : this.localizationService.translate(
              (assetName ?? {}) as LocalizedText,
              lang,
            ) ||
            (assetName as LocalizedText | undefined)?.en ||
            '';
      return {
        rewardId,
        quantity: full.gameData.quantity ?? 0,
        assetName: localizedName,
        assetId: full.assetData?.assetId ?? 0,
        assetType: String(full.assetData?.assetType ?? ''),
        currencyType: full.assetData?.currencyType,
      };
    } catch (error) {
      console.log('Mission reward resolve failed', rewardId, error);
      return {
        rewardId,
        quantity: 0,
        assetName: '',
        assetId: 0,
        assetType: '',
      };
    }
  }

  /** Require Progress Id for API or internal callers. */
  async requireProgressId(userId: string, seasonId: number): Promise<string> {
    const doc = await this.progressService.findByUserAndSeasonOrNull(
      userId,
      seasonId,
    );
    if (!doc?._id) {
      throw new NotFoundException(
        'Mission progress not found for this user and season',
      );
    }
    return String(doc._id);
  }
}
