import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankSeasonService } from '../season/rank-season.service';
import { RemoteConfigService } from '../config/config.service';
import { carrySeasonState, subTierSizesOf } from './season-rank-reset';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  PlayerRankState,
  RankSubTier,
} from './schemas/player-rank-state.schema';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import {
  correctRankMatch,
  reverseRankMatch,
  type LadderPlace,
  type RankCorrection,
  type RankReversal,
} from './rank-reversal';
import {
  defaultSubTierForRank,
  isHigherOrEqualPrestige,
  PlayerRankStatePatch,
} from './types/player-rank-state.type';
import { RankConfigService } from '../rank-config/rank-config.service';
import { getLadderTier } from './rank-progression.engine';
import {
  playerRankStateCacheKey,
  playerRankStateUserPattern,
} from './rank-cache.keys';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameDataService } from '../gameData/gameData.service';
import { AssetDataService } from '../assetData/assetData.service';
import { rankRewardItems } from './rank-reward-items';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedText } from '../localization/schema/localizedText.schema';

type RankRewardStatus = 'locked' | 'claimed';

type RankClientView = {
  rank: PlayerRankNo;
  displayName: string;
  subTierCount: number;
  xpPerSubTier: number;
  cumulativeXpRequired: number;
  status: RankRewardStatus;
  assetName: string;
  assetType: AssetType;
  assetId: number;
  subTierMarkers?: { subTier: string }[];
};

export type PlayerRankStateClientView = {
  season: {
    seasonId: number;
    name: string;
    totalWeeks: number;
    startDate: Date;
    endDate: Date;
  };
  player: {
    rank: PlayerRankNo;
    subTier: RankSubTier;
    rankXp: number;
    cumulativeRankXp: number;
    demotionShieldActive: boolean;
  };
  ranks: RankClientView[];
};

/** Tries to write a reversal while other matches of the Captain settle. */
const REVERSAL_ATTEMPTS = 5;

const placeOf = (
  row: Pick<PlayerRankState, 'rank' | 'subTier' | 'rankXp'>,
): LadderPlace => ({
  rank: row.rank,
  subTier: row.subTier,
  rankXp: row.rankXp,
});

/**
 * Seasonal rank rows (BF21): one row per Captain per `season_calendar`
 * season (`RankSeasonService`). A Captain's first read of a new season
 * creates that season's row from the soft reset of their latest earlier row
 * (Rank Algorithm #21 / #22); no placement matches and no decay (#27).
 */
@Injectable()
export class PlayerRankStateService {
  private readonly logger = new Logger(PlayerRankStateService.name);

  constructor(
    private readonly stateRepo: PlayerRankStateRepository,
    private readonly rankSeasons: RankSeasonService,
    private readonly config: RemoteConfigService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
    private readonly rankConfigService: RankConfigService,
    private readonly playerRankService: PlayerRankService,
    private readonly gameDataService: GameDataService,
    private readonly assetDataService: AssetDataService,
    private readonly gameSettingService: GameSettingService,
    private readonly localizationService: LocalizationService,
  ) {}

  /** Picks LocalizedText for the viewer language with English fallback. */
  private localizeText(
    field: LocalizedText | string | undefined | null,
    lang: Language,
  ): string {
    if (!field) return '';
    if (typeof field === 'string') return field;
    return this.localizationService.translate(field, lang) ?? field.en ?? '';
  }

  /** Redis key helper for one user+season row. */
  private cacheKey(userId: string, seasonId: number) {
    return playerRankStateCacheKey(userId, seasonId);
  }

  /** Drops cached rank state for one user and season after a write. */
  async invalidateCache(userId: string, seasonId: number) {
    await this.redisService.del(this.cacheKey(userId, seasonId));
  }

  /** Drop every season cache for a user (account delete / future rollover). */
  async invalidateAllForUser(userId: string) {
    await this.redisService.delPattern(playerRankStateUserPattern(userId));
  }

  /**
   * Seasonal state on the current rank season. The `season_calendar` clock
   * always has a season (pre-launch = Season 1), so this is never null; the
   * nullable type stays for the BF19 callers.
   */
  async ensureForCurrentSeason(
    userId: string,
  ): Promise<MongoEntity<PlayerRankState> | null> {
    return this.ensureForUser(userId, await this.currentSeasonId());
  }

  /**
   * Seasonal state for the season containing `at`: a match counts for the
   * season it started in (Rank Algorithm #16).
   */
  async ensureForSeasonAt(
    userId: string,
    at: Date,
  ): Promise<MongoEntity<PlayerRankState>> {
    return this.ensureForUser(userId, await this.rankSeasons.seasonIdAt(at));
  }

  /** The current rank season id (`season_calendar`). */
  async currentSeasonId(now?: Date): Promise<number> {
    return this.rankSeasons.seasonIdAt(now);
  }

  /** Resolves target season: explicit id, otherwise the current rank season. */
  async resolveSeasonId(seasonId?: number): Promise<number> {
    if (seasonId !== undefined) {
      return seasonId;
    }
    return this.currentSeasonId();
  }

  /** One page of a season's rows with highest rank `peakAtLeast` or higher (season-end trail). */
  async listSeasonPeaks(opts: {
    seasonId: number;
    peakAtLeast: PlayerRankNo;
    afterId?: string;
    limit: number;
  }) {
    return this.stateRepo.findSeasonPeaks(opts);
  }

  /** Reads seasonal state with Redis cache when no projection is requested. */
  async findByUserAndSeason(
    userId: string,
    seasonId?: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRankState> | null> {
    const sid = await this.resolveSeasonId(seasonId);

    if (!projection) {
      const cached = await this.redisService.get(this.cacheKey(userId, sid));
      if (cached) {
        return JSON.parse(cached);
      }
    }

    const doc = await this.stateRepo.findByUserAndSeason(
      userId,
      sid,
      projection,
    );

    if (doc && !projection) {
      await this.redisService.set(this.cacheKey(userId, sid), doc);
    }

    return doc;
  }

  /**
   * Idempotent: creates the season's row on first read. With an earlier
   * season's row it is the soft reset of the latest one (+ the PRG-04 reveal);
   * a Captain's first season starts at User.rank (Salik for a new Captain).
   */
  async ensureForUser(
    userId: string,
    seasonId?: number,
  ): Promise<MongoEntity<PlayerRankState>> {
    const sid = await this.resolveSeasonId(seasonId);
    const existing = await this.stateRepo.findByUserAndSeason(userId, sid);
    if (existing) {
      if (!(await this.redisService.get(this.cacheKey(userId, sid)))) {
        await this.redisService.set(this.cacheKey(userId, sid), existing);
      }
      return existing;
    }

    const row = await this.newSeasonRow(userId, sid);

    try {
      const created = await this.stateRepo.create({
        userId,
        seasonId: sid,
        ...row,
      });
      const lean = created.toObject() as MongoEntity<PlayerRankState>;
      await this.redisService.set(this.cacheKey(userId, sid), lean);
      return lean;
    } catch (error: any) {
      // Race: another request created the unique (userId, seasonId) row.
      if (error?.code === 11000) {
        return this.stateRepo.requireByUserAndSeason(userId, sid);
      }
      throw error;
    }
  }

  /** Fields of a season's first row: soft reset or a first-season start. */
  private async newSeasonRow(userId: string, seasonId: number) {
    const prev = await this.stateRepo.findLatestBefore(userId, seasonId);
    if (prev) {
      const [{ soft_reset }, ladder] = await Promise.all([
        this.config.get('rank'),
        this.rankConfigService.getActive(),
      ]);
      return carrySeasonState(
        prev,
        seasonId,
        soft_reset,
        subTierSizesOf(ladder.ladder),
      );
    }
    const user = await this.userService.findLeanById(userId, { rank: 1 });
    const rank = user ? user.rank : PlayerRankNo.SALIK;
    return {
      rank,
      subTier: defaultSubTierForRank(rank),
      rankXp: 0,
      demotionShieldActive: false,
      duelWinStreak: 0,
      lastRankedMatchAt: null,
      lastDecayAt: null,
      placementRemaining: 0,
      peakRankThisSeason: rank,
      seasonEndReveal: null,
    };
  }

  /**
   * A match that started before the reset settled after it (Rank #16) and
   * changed the ended season's row. If the next season's row exists and has
   * no ranked match yet, it is re-landed from the updated row (the PRG-04
   * reveal keeps its shown state). Returns the re-landed row, else null.
   */
  async relandAfterLateMatch(
    userId: string,
    endedSeasonId: number,
  ): Promise<MongoEntity<PlayerRankState> | null> {
    const nextId = endedSeasonId + 1;
    const [ended, next] = await Promise.all([
      this.stateRepo.findByUserAndSeason(userId, endedSeasonId),
      this.stateRepo.findByUserAndSeason(userId, nextId),
    ]);
    if (!ended || !next || next.lastRankedMatchAt) return null;
    const [{ soft_reset }, ladder] = await Promise.all([
      this.config.get('rank'),
      this.rankConfigService.getActive(),
    ]);
    const carried = carrySeasonState(
      ended,
      nextId,
      soft_reset,
      subTierSizesOf(ladder.ladder),
    );
    if (
      next.rank === carried.rank &&
      next.subTier === carried.subTier &&
      next.rankXp === carried.rankXp &&
      next.seasonEndReveal?.endRank === carried.seasonEndReveal.endRank
    ) {
      return null;
    }
    const updated = await this.stateRepo.updateByUserAndSeason(userId, nextId, {
      rank: carried.rank,
      subTier: carried.subTier,
      rankXp: carried.rankXp,
      peakRankThisSeason: carried.peakRankThisSeason,
      seasonEndReveal: {
        ...carried.seasonEndReveal,
        shownAt: next.seasonEndReveal?.shownAt ?? null,
      },
    });
    await this.redisService.set(this.cacheKey(userId, nextId), updated);
    if (nextId === (await this.currentSeasonId())) {
      await this.syncUserDisplayRank(userId, carried.rank);
    }
    return updated;
  }

  async updateState(
    userId: string,
    patch: PlayerRankStatePatch,
    seasonId?: number,
    /**
     * When provided (e.g. settle already called ensureForUser), skips another
     * ensureForUser + season resolve for peak-rank merge / sid.
     */
    knownCurrent?: Pick<PlayerRankState, 'peakRankThisSeason' | 'seasonId'>,
  ): Promise<MongoEntity<PlayerRankState>> {
    const sid =
      seasonId ?? knownCurrent?.seasonId ?? (await this.resolveSeasonId());
    const current = knownCurrent ?? (await this.ensureForUser(userId, sid));
    const nextPatch = this.withPeak(patch, current.peakRankThisSeason);

    const updated = await this.stateRepo.updateByUserAndSeason(
      userId,
      sid,
      nextPatch,
    );
    await this.afterWrite(userId, sid, updated, nextPatch);
    return updated;
  }

  /**
   * M28 R2: updateState once per match (settle). The patch is written with
   * `matchId` in one update, so a settle retry after the write changes
   * nothing (`applied` false). Once the write is in, a failure of the cache
   * or User.rank refresh is logged, not thrown: a retry could not redo it.
   */
  async updateStateOnce(
    userId: string,
    patch: PlayerRankStatePatch,
    seasonId: number,
    current: Pick<
      PlayerRankState,
      'peakRankThisSeason' | 'rank' | 'subTier' | 'rankXp'
    >,
    matchId: string,
  ): Promise<{ doc: MongoEntity<PlayerRankState>; applied: boolean }> {
    const nextPatch = this.withPeak(patch, current.peakRankThisSeason);
    const res = await this.stateRepo.updateByUserAndSeasonOnce(
      userId,
      seasonId,
      nextPatch,
      matchId,
      placeOf(current),
    );
    if (res.applied) {
      await this.afterWrite(userId, seasonId, res.doc, nextPatch).catch((err) =>
        this.logger.error(
          `rank state ${userId} season ${seasonId} match ${matchId}: refresh after write: ${String(err)}`,
        ),
      );
    }
    return res;
  }

  /**
   * BF69 (Anti-Cheat #12): takes one voided match off its season's ladder, at
   * most once per match. A repeat returns the first take-back and only
   * refreshes what follows from the row (cache, User.rank, the next season's
   * start), so a half-finished one is completed. Null when the Captain has no
   * row for that season.
   */
  async reverseMatch(
    userId: string,
    seasonId: number,
    match: Pick<RankReversal, 'matchId' | 'paidAt' | 'at'> & {
      before: LadderPlace;
      after: LadderPlace;
    },
  ): Promise<RankReversal | null> {
    for (let attempt = 0; attempt < REVERSAL_ATTEMPTS; attempt++) {
      const row = await this.stateRepo.findByUserAndSeason(userId, seasonId);
      if (!row) return null;
      const reversals = row.rankReversals ?? [];
      let done = reversals.find((r) => r.matchId === match.matchId);
      let doc: MongoEntity<PlayerRankState> | null = row;
      if (!done) {
        const { ladder } = await this.rankConfigService.getActive();
        const from = placeOf(row);
        // BF84: what changed an earlier match after this one paid moves the
        // floor; what changed it before is already in `match.before`.
        const paidAt = match.paidAt.getTime();
        const changedLater = (m: { paidAt?: Date; at: Date }) =>
          m.paidAt !== undefined &&
          new Date(m.paidAt).getTime() < paidAt &&
          new Date(m.at).getTime() > paidAt;
        const corrections = row.rankCorrections ?? [];
        const earlier = reversals.filter(changedLater);
        // A corrected match voided later took back what its correction
        // really added; only that much stands for it, not what it owed.
        const voidedLater = new Set(earlier.map((r) => r.matchId));
        done = {
          matchId: match.matchId,
          ...reverseRankMatch({
            current: from,
            before: match.before,
            after: match.after,
            corrected: corrections.find((c) => c.matchId === match.matchId)
              ?.added,
            earlier,
            earlierCorrections: corrections
              .filter((c) => c.matchId !== match.matchId && changedLater(c))
              .map((c) =>
                voidedLater.has(c.matchId) ? { ...c, owed: c.added } : c,
              ),
            ladder,
          }),
          from,
          paidAt: match.paidAt,
          at: match.at,
        };
        doc = await this.stateRepo.applyReversal(userId, seasonId, done);
        if (!doc) continue; // the row moved (a match settled meanwhile)
      }
      await this.afterWrite(userId, seasonId, doc, { rank: doc.rank });
      return done;
    }
    throw new ConflictException(
      `Rank state of season ${seasonId} keeps changing, try again`,
    );
  }

  /**
   * BF73 (Rank Algorithm #29): adds the RXP a corrected match was missing to
   * its season's ladder, at most once per match. A repeat returns the first
   * correction and refreshes what follows from the row, as reverseMatch does.
   * Null when the Captain has no row for that season.
   */
  async correctMatch(
    userId: string,
    seasonId: number,
    match: { matchId: string; add: number; paidAt?: Date; at: Date },
  ): Promise<RankCorrection | null> {
    for (let attempt = 0; attempt < REVERSAL_ATTEMPTS; attempt++) {
      const row = await this.stateRepo.findByUserAndSeason(userId, seasonId);
      if (!row) return null;
      let done = row.rankCorrections?.find((c) => c.matchId === match.matchId);
      let doc: MongoEntity<PlayerRankState> | null = row;
      if (!done) {
        const { ladder } = await this.rankConfigService.getActive();
        const from = placeOf(row);
        done = {
          matchId: match.matchId,
          ...correctRankMatch({ current: from, add: match.add, ladder }),
          owed: Math.max(0, match.add),
          ...(match.paidAt ? { paidAt: match.paidAt } : {}),
          from,
          at: match.at,
        };
        doc = await this.stateRepo.applyCorrection(userId, seasonId, done);
        if (!doc) continue; // the row moved (a match settled meanwhile)
      }
      await this.afterWrite(userId, seasonId, doc, { rank: doc.rank });
      return done;
    }
    throw new ConflictException(
      `Rank state of season ${seasonId} keeps changing, try again`,
    );
  }

  /** A promotion also raises the season peak (unless the patch sets it). */
  private withPeak(
    patch: PlayerRankStatePatch,
    peak: PlayerRankNo,
  ): PlayerRankStatePatch {
    const nextPatch = { ...patch };
    if (
      nextPatch.rank !== undefined &&
      nextPatch.peakRankThisSeason === undefined &&
      isHigherOrEqualPrestige(nextPatch.rank, peak)
    ) {
      nextPatch.peakRankThisSeason = nextPatch.rank;
    }
    return nextPatch;
  }

  /** Cache and User.rank after a rank-state write. */
  private async afterWrite(
    userId: string,
    sid: number,
    updated: MongoEntity<PlayerRankState>,
    nextPatch: PlayerRankStatePatch,
  ): Promise<void> {
    await this.invalidateCache(userId, sid);
    await this.redisService.set(this.cacheKey(userId, sid), updated);

    // User.rank shows the current season only; a late match on an ended
    // season (Rank #16) re-lands the next season's start instead.
    const currentId = await this.currentSeasonId();
    if (sid === currentId) {
      if (nextPatch.rank !== undefined) {
        await this.syncUserDisplayRank(userId, nextPatch.rank);
      }
    } else {
      // A void can be more than one season late (BF69): each later season
      // without a ranked match starts again from the one before it.
      for (let ended = sid; ended < currentId; ended++) {
        if (!(await this.relandAfterLateMatch(userId, ended))) break;
      }
    }
  }

  /**
   * Denormalize ladder rank onto User.rank for lobby / friends / profile.
   */
  async syncUserDisplayRank(userId: string, rank: PlayerRankNo): Promise<void> {
    const user = await this.userService.findLeanById(userId, { rank: 1 });
    if (!user || user.rank === rank) {
      return;
    }
    await this.userService.updateById(userId, { rank });
  }

  /**
   * Test/migration helper: ensure a seasonal rank-state row exists for every user.
   * Idempotent — existing rows for the active season are left as-is.
   */
  async seedForAllUsers(): Promise<{
    ok: boolean;
    totalUsers: number;
    ensured: number;
    seasonId: number;
  }> {
    const seasonId = await this.resolveSeasonId();
    const users = await this.userService.findAll({ _id: 1 });
    if (!users?.length) {
      return { ok: true, totalUsers: 0, ensured: 0, seasonId };
    }

    await Promise.all(
      users.map((user) => this.ensureForUser(String(user._id), seasonId)),
    );

    return {
      ok: true,
      totalUsers: users.length,
      ensured: users.length,
      seasonId,
    };
  }

  /**
   * Ladder widget for the authenticated player (creates seasonal row if missing).
   */
  async getMyClientView(userId: string): Promise<PlayerRankStateClientView> {
    const [state, lang] = await Promise.all([
      this.ensureForUser(userId),
      this.gameSettingService.getUserLang(userId),
    ]);
    return this.toClientView(state, lang);
  }

  /**
   * Public ladder view. Does not create a row for the other player.
   */
  async getClientViewForUser(
    userId: string,
    viewerId?: string,
  ): Promise<PlayerRankStateClientView> {
    const sid = await this.resolveSeasonId();
    const lang = await this.gameSettingService.getUserLang(viewerId ?? userId);
    const existing = await this.findByUserAndSeason(userId, sid);
    if (existing) {
      return this.toClientView(existing, lang);
    }

    const user = await this.userService.findLeanById(userId, { rank: 1 });
    const rank = user?.rank ?? PlayerRankNo.SALIK;
    return this.toClientView(
      {
        seasonId: sid,
        rank,
        subTier: defaultSubTierForRank(rank),
        rankXp: 0,
        demotionShieldActive: false,
        duelWinStreak: 0,
        peakRankThisSeason: rank,
        lastRankedMatchAt: null,
        placementRemaining: 0,
      },
      lang,
    );
  }

  /** Ladder view looked up by public playerId (not Mongo user id). */
  async getClientViewByPlayerId(
    playerId: string,
    viewerId?: string,
  ): Promise<PlayerRankStateClientView> {
    const user = await this.userService.existsByPlayerId(playerId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.getClientViewForUser(String(user._id), viewerId);
  }

  /** Assembles season header, player bar, and rank reward ladder for the client. */
  private async toClientView(
    state: Pick<
      PlayerRankState,
      | 'seasonId'
      | 'rank'
      | 'subTier'
      | 'rankXp'
      | 'demotionShieldActive'
      | 'duelWinStreak'
      | 'peakRankThisSeason'
      | 'lastRankedMatchAt'
      | 'placementRemaining'
    > & { seasonId?: number },
    lang: Language,
  ): Promise<PlayerRankStateClientView> {
    const seasonId = state.seasonId ?? (await this.resolveSeasonId());
    const [season, config, rankCatalog] = await Promise.all([
      this.rankSeasons.bySeasonId(seasonId),
      this.rankConfigService.getActive(),
      this.playerRankService.findAll({
        rank: 1,
        displayName: 1,
        rewardId: 1,
      }),
    ]);
    const ladder = [...config.ladder].sort((a, b) => b.rank - a.rank);
    const catalogByRank = new Map(rankCatalog.map((row) => [row.rank, row]));
    // Each rank's reward is its GDD rank-up item (DEC-041 for Ameer); only a
    // rank with none (Salik) or an unresolved id reads player-rank.rewardId.
    const items = await rankRewardItems(
      this.assetDataService,
      ladder.map((tier) => tier.rank),
    );
    const legacyTiers = ladder.filter((tier) => !items.has(tier.rank));
    const legacyIds = legacyTiers.map((tier) => {
      const rewardId = catalogByRank.get(tier.rank)?.rewardId;
      if (!rewardId) {
        throw new NotFoundException(`Rank ${tier.rank} reward not found`);
      }
      return String(rewardId);
    });
    const legacyDocs = legacyIds.length
      ? await this.gameDataService.getGameAndAssetFullDocs(legacyIds)
      : [];
    const legacyByRank = new Map(
      legacyTiers.map((tier, index) => [
        tier.rank,
        legacyDocs[index].assetData,
      ]),
    );

    let cumulativeRequired = 0;
    const ranks: RankClientView[] = ladder.map((tier) => {
      const catalog = catalogByRank.get(tier.rank);
      if (!catalog) {
        throw new NotFoundException(`Rank ${tier.rank} not found`);
      }
      const reward = items.get(tier.rank) ?? legacyByRank.get(tier.rank)!;
      const view: RankClientView = {
        rank: tier.rank,
        displayName: this.localizeText(catalog.displayName, lang),
        subTierCount: tier.subTierCount,
        xpPerSubTier: tier.xpPerSubTier,
        cumulativeXpRequired: cumulativeRequired,
        status: state.peakRankThisSeason <= tier.rank ? 'claimed' : 'locked',
        assetName: this.localizeText(reward.assetName, lang),
        assetType: reward.assetType,
        assetId: reward.assetId,
      };

      if (tier.subTierCount > 0) {
        view.subTierMarkers = Array.from(
          { length: tier.subTierCount },
          (_, markerIndex) => ({
            subTier: ['I', 'II', 'III'][markerIndex] ?? String(markerIndex + 1),
          }),
        );
      }

      cumulativeRequired += Math.max(1, tier.subTierCount) * tier.xpPerSubTier;
      return view;
    });

    const currentTier = getLadderTier(config, state.rank);
    const currentRankBase =
      ranks.find((rank) => rank.rank === state.rank)?.cumulativeXpRequired ?? 0;
    const clearedSubTiers =
      currentTier.subTierCount > 0 ? Math.max(0, state.subTier - 1) : 0;
    const maxLadderXp =
      ranks.find((rank) => rank.rank === PlayerRankNo.SULTAN_X)
        ?.cumulativeXpRequired ?? cumulativeRequired;
    const cumulativeRankXp = Math.min(
      maxLadderXp,
      currentRankBase +
        clearedSubTiers * currentTier.xpPerSubTier +
        state.rankXp,
    );

    return {
      season: {
        seasonId,
        name: this.localizeText(season.name, lang),
        totalWeeks: season.totalWeeks,
        startDate: season.startDate,
        endDate: season.endDate,
      },
      player: {
        rank: state.rank,
        subTier: state.subTier,
        rankXp: state.rankXp,
        cumulativeRankXp,
        demotionShieldActive: state.demotionShieldActive,
      },
      ranks,
    };
  }

  /** Deletes all seasonal rows and clears Redis keys on account removal. */
  async deleteByUserId(userId: string) {
    const states = await this.stateRepo.findByUserId(userId, {
      seasonId: 1,
    });
    await this.stateRepo.deleteByUserId(userId);
    await Promise.all([
      ...states.map((s) => this.invalidateCache(userId, s.seasonId)),
      this.invalidateAllForUser(userId),
    ]);
    return { status: true };
  }
}
