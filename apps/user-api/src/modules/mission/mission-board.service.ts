import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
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
import {
  MissionDifficulty,
  MissionProgressStatus,
  MissionType,
  toProgressUnits,
} from './types/mission.type';
import {
  MissionBoardItem,
  MissionBoardResponse,
  MissionBoardReward,
} from './types/mission-board.type';
import {
  capBoardWindow,
  computeSeasonMissionWindow,
  nextMissionWindowStatus,
  windowStatusGuard,
} from './mission-window.util';
import { MissionProgressItemDto } from '../mission-progress/dto/mission-progress.dto';
import { Types } from 'mongoose';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from '../config/config.service';
import { missionRc } from './mission-board.rules';
import { nextMissionResets } from './mission-window.util';
import { LocalizedText } from '../localization/schema/localizedText.schema';
import { BattlePassService } from '../battle-pass/battle-pass.service';
import { AbHooksService } from '../ab-hooks/ab-hooks.service';
import { MissionAssignedService } from './mission-assigned.service';

type WindowProgressChange =
  | { kind: 'insert'; item: MissionProgressItemDto }
  | {
      kind: 'status';
      missionId: number;
      status: MissionProgressStatus;
      expectedStatuses: MissionProgressStatus[];
    };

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

type DifficultyName = MissionBoardItem['difficulty'];

const DIFFICULTY_NAME: Record<MissionDifficulty, DifficultyName> = {
  [MissionDifficulty.EASY]: 'easy',
  [MissionDifficulty.MEDIUM]: 'medium',
  [MissionDifficulty.HARD]: 'hard',
};

@Injectable()
export class MissionBoardService {
  private readonly logger = new Logger(MissionBoardService.name);
  /** Over-slot catalog rows already logged (season:day:week), once each. */
  private readonly overSlotLogged = new Set<string>();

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
    private readonly config: RemoteConfigService,
    @Optional()
    @Inject(forwardRef(() => BattlePassService))
    private readonly battlePass?: BattlePassService,
    // BF16 (PC-2): EX-007 daily mission RC arm per Captain and mission day.
    @Optional() private readonly abHooks?: AbHooksService,
    // BF16 (Maulik §86): EV-010 `assigned` + the EX-007 exposure.
    @Optional() private readonly assigned?: MissionAssignedService,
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

    await this.repairFinishedMissions(
      userId,
      season.seasonId,
      windowMissions,
      progressByMissionId,
    );

    const rewardCache = new Map<string, MissionBoardReward>();
    const economy = await this.config.get('economy');
    // BF16 EX-007: the Captain's daily RC row for this mission day (Riyadh).
    const resets = nextMissionResets(season);
    const missionDay = new Date(resets.daily.getTime() - 86_400_000);
    const { table: rcTable, arm: rcArm } = this.abHooks
      ? await this.abHooks.missionTable(
          userId,
          missionDay,
          economy.mission_rc_table,
        )
      : { table: economy.mission_rc_table, arm: null };
    // M23: BPXP per mission from the active pass's board (null without a pass).
    const bpxpOf = this.battlePass ? await this.battlePass.bpxpLookup() : null;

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
        taskType: mission.taskType,
        matchType: mission.matchType ?? null,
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
        difficulty: DIFFICULTY_NAME[mission.difficulty] ?? 'easy',
        rc: missionRc(mission.type, mission.difficulty, rcTable),
        bpxp: bpxpOf
          ? bpxpOf({
              seasonId: mission.seasonId,
              missionId: mission.missionId,
              type: mission.type,
              day: mission.day ?? null,
              week: mission.week ?? null,
              taskType: mission.taskType,
              mode: mission.mode,
              target: mission.target,
              difficulty: mission.difficulty,
            })
          : null,
      });
    }

    // BF16 (Maulik §86): EV-010 `mission_event` action=assigned once per
    // Captain, mission and day when the board first shows the day's daily
    // missions; the EX-007 exposure (EV-039) is logged at the same point.
    if (this.assigned) {
      const shown = new Set(
        items
          .filter((i) => i.type === MissionType.DAILY)
          .map((i) => i.missionId),
      );
      await this.assigned.noteDailyShown(
        userId,
        missionDay,
        windowMissions
          .filter((m) => shown.has(m.missionId))
          .map((m) => ({
            missionId: m.missionId,
            difficulty: m.difficulty,
            rc: missionRc(m.type, m.difficulty, rcTable),
          })),
        rcArm,
      );
    }
    return {
      resets: {
        daily: resets.daily.toISOString(),
        weekly: resets.weekly.toISOString(),
      },
      server_now: new Date().toISOString(),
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
   * missions at count/stateCount 0. No-op if doc already exists, or when no
   * season is current (BF19 §75.9: sign-up must not fail; the board answers
   * NO_ACTIVE_SEASON until a season is active).
   */
  async ensureForUser(userId: string) {
    const season = await this.seasonService.currentSeason();
    if (!season) return null;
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
   * Repairs current day/week rows whose count already reached the target.
   * Skips CLAIMED rows that already have a reward id.
   * Grants once when gameDataTrnxId is missing; otherwise only sets CLAIMED.
   */
  private async repairFinishedMissions(
    userId: string,
    seasonId: number,
    windowMissions: MongoEntity<Mission>[],
    progressByMissionId: Map<
      number,
      {
        status: MissionProgressStatus;
        count?: number;
        gameDataTrnxId?: unknown;
      }
    >,
  ) {
    for (const mission of windowMissions) {
      const item = progressByMissionId.get(mission.missionId);
      if (!item) continue;
      if ((item.count ?? 0) < mission.target) continue;
      if (
        item.status === MissionProgressStatus.CLAIMED &&
        item.gameDataTrnxId
      ) {
        continue;
      }
      if (
        item.status === MissionProgressStatus.LOCKED ||
        item.status === MissionProgressStatus.EXPIRED
      ) {
        continue;
      }

      try {
        item.status = await this.trxnService.repairReachedMission({
          userId,
          seasonId,
          missionId: mission.missionId,
        });
      } catch (error) {
        console.error(
          'Mission completion repair failed',
          mission.missionId,
          error,
        );
      }
    }
  }

  /**
   * Ensures progress exists and activates current day/week missions.
   * Expires ACTIVE/COMPLETED items outside the current window.
   * Writes only the rows whose window status changed.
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
    const { data: rows } = await this.missionService.findBySeasonId(seasonId);
    // Targets in progress units (SR1 in seconds) for every comparison below.
    // BF53 · TC-268: no more than 2 daily / 6 weekly on today's board.
    const { kept: catalog, dropped } = capBoardWindow(
      rows.map(toProgressUnits),
      currentDay,
      currentWeek,
    );
    this.logOverSlots(seasonId, currentDay, currentWeek, dropped);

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

    let progressSnapshot = progressDoc!;
    const changes = this.collectWindowChanges(
      catalog,
      progressSnapshot.progress ?? [],
      currentDay,
      currentWeek,
    );

    if (!changes.length) {
      return { progress: progressSnapshot as any, catalog };
    }

    let progressId = normalizeMongoId(progressSnapshot._id);
    if (!progressId || !Types.ObjectId.isValid(progressId)) {
      await this.progressService.invalidateUserSeasonCache(userId, seasonId);
      const fresh = await this.progressService.findByUserAndSeasonOrNull(
        userId,
        seasonId,
      );
      progressId = normalizeMongoId(fresh?._id);
      if (!progressId || !Types.ObjectId.isValid(progressId) || !fresh) {
        throw new NotFoundException(
          'Mission progress document id missing after seed; re-fetch failed',
        );
      }
      progressSnapshot = fresh;
    }

    try {
      const progress = await this.applyWindowChanges(
        progressId,
        changes,
        progressSnapshot,
      );
      return { progress, catalog };
    } catch (error) {
      await this.progressService.invalidateUserSeasonCache(userId, seasonId);
      const fresh = await this.progressService.findByUserAndSeasonOrNull(
        userId,
        seasonId,
      );
      const freshId = normalizeMongoId(fresh?._id);
      if (!freshId || !Types.ObjectId.isValid(freshId) || !fresh) {
        throw error;
      }
      const progress = await this.applyWindowChanges(freshId, changes, fresh);
      return { progress, catalog };
    }
  }

  /**
   * Rows to insert or retarget. Unchanged rows, including a just-completed
   * mission, are omitted so a stale read cannot write them back.
   */
  private collectWindowChanges(
    catalog: MongoEntity<Mission>[],
    progress: Array<{
      missionId: number;
      status: MissionProgressStatus;
      count?: number;
    }>,
    currentDay: number,
    currentWeek: number,
  ): WindowProgressChange[] {
    const existingById = new Map(progress.map((p) => [p.missionId, p]));
    const changes: WindowProgressChange[] = [];

    for (const mission of catalog) {
      const inWindow = this.isInCurrentWindow(mission, currentDay, currentWeek);
      const existing = existingById.get(mission.missionId);

      if (!existing) {
        if (!inWindow) continue;
        changes.push({
          kind: 'insert',
          item: {
            missionId: mission.missionId,
            type: mission.type,
            count: 0,
            stateCount: 0,
            status: MissionProgressStatus.ACTIVE,
          },
        });
        continue;
      }

      const next = nextMissionWindowStatus({
        status: existing.status,
        count: existing.count ?? 0,
        target: mission.target,
        inWindow,
      });
      if (!next || next === existing.status) continue;

      changes.push({
        kind: 'status',
        missionId: mission.missionId,
        status: next,
        expectedStatuses: windowStatusGuard(next),
      });
    }

    return changes;
  }

  /**
   * Applies the inserts one row at a time and the status changes in one bulk
   * write (each with its expectedStatuses guard), then refreshes the caches
   * once. A new Captain's progress is seeded with every season mission
   * (ensureForUser), so their first sync expires ~100 rows; a cache
   * write-through per row (each a Redis keyspace scan) held their first
   * match's settle 30-90 s, and the post-match result with it.
   */
  private async applyWindowChanges(
    progressId: string,
    changes: WindowProgressChange[],
    snapshot: { progress?: unknown },
  ) {
    let latest: any = snapshot;
    let saved: Awaited<
      ReturnType<MissionProgressService['updateProgressItemStatuses']>
    > = null;

    for (const change of changes) {
      if (change.kind !== 'insert') continue;
      const updated = await this.progressService.upsertProgressItem(
        progressId,
        change.item,
        { writeThrough: false },
      );
      if (updated) saved = updated;
    }

    const statuses = changes.flatMap((c) =>
      c.kind === 'status'
        ? [
            {
              missionId: c.missionId,
              status: c.status,
              expectedStatuses: c.expectedStatuses,
            },
          ]
        : [],
    );
    if (statuses.length) {
      const updated = await this.progressService.updateProgressItemStatuses(
        progressId,
        statuses,
        { writeThrough: false },
      );
      if (updated) saved = updated;
    }

    if (saved) {
      await this.progressService.writeThrough(saved);
      latest =
        typeof saved.toObject === 'function'
          ? saved.toObject({ depopulate: true })
          : saved;
    }
    return latest;
  }

  /** Catalog rows past a board's slots: a catalog error for admin to fix. */
  private logOverSlots(
    seasonId: number,
    day: number,
    week: number,
    dropped: Pick<Mission, 'missionId' | 'type'>[],
  ) {
    if (!dropped.length) return;
    const key = `${seasonId}:${day}:${week}`;
    if (this.overSlotLogged.has(key)) return;
    this.overSlotLogged.add(key);
    this.logger.warn(
      `season ${seasonId} day ${day} / week ${week}: missions ${dropped
        .map((m) => `${m.missionId} (${m.type})`)
        .join(
          ', ',
        )} are past the board's 2 daily / 6 weekly slots and are not shown (Mission Machine KP1)`,
    );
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
