import { identityIds } from '@/modules/catalog/starter-identity';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleInit,
  forwardRef,
} from '@nestjs/common';
import { CrewScoreRefreshScheduler } from './crew-score-refresh.scheduler';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';
import { CrewScoreSourceRepository } from './repositories/crew-score-source.repository';
import { RankSeasonService } from '../season/rank-season.service';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewService } from '../crew/crew.service';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CrewConfigService } from '../crew-config/crew-config.service';
import { LocalizationService } from '../localization/localization.service';
import { RemoteConfigService } from '../config/config.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RedisService } from '../redis/redis.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import {
  CrewLeaderboard,
  CrewLeaderboardRow,
  CrewLeaderboardSeason,
  CrewMemberSeasonView,
  CrewSeasonAbove,
  CrewSeasonContributor,
  CrewSeasonSummary,
  CrewStanding,
} from '../crew/types/crew.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedText } from '../localization/schema/localizedText.schema';
import { Season } from '../season/schemas/season.schema';
import { CrewSeasonScore } from './schemas/crew-season-score.schema';
import { MongoEntity } from '@/types/common.type';
import {
  CREW_MIN_QUALIFIED_MEMBERS,
  CREW_TOP_STAMP_PLACES,
  crewSeasonScore,
  crewTierReached,
  seasonLadderRxp,
} from './crew-score';

const CREW_ROLE_NAME: Record<CrewRole, string> = {
  [CrewRole.LEADER]: 'Leader',
  [CrewRole.OFFICER]: 'Officer',
  [CrewRole.MEMBER]: 'Member',
};

/** A crew view older than this recomputes first (covers matches with 0 RXP). */
const STALE_MS = 5 * 60 * 1000;
const SEASON_END_PAGE = 200;
const SEASON_END_LOCK_MS = 10 * 60 * 1000;
const LISTED_BACKFILL_LOCK_MS = 10 * 60 * 1000;

export type CrewSeasonEndResult = {
  seasonId: number;
  status: 'done' | 'not_ended' | 'busy';
  stamped?: number;
};

@Injectable()
export class CrewSeasonScoreService
  implements OnModuleInit, OnApplicationBootstrap
{
  private readonly logger = new Logger(CrewSeasonScoreService.name);

  constructor(
    private readonly scoreRepo: CrewSeasonScoreRepository,
    private readonly sources: CrewScoreSourceRepository,
    /** BF21: crew seasons follow the rank season (`season_calendar`). */
    @Inject(forwardRef(() => RankSeasonService))
    private readonly rankSeasons: RankSeasonService,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(forwardRef(() => CrewService))
    private readonly crewService: CrewService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewConfigService: CrewConfigService,
    private readonly localizationService: LocalizationService,
    private readonly config: RemoteConfigService,
    private readonly rankConfig: RankConfigService,
    @Inject(forwardRef(() => RedisService))
    private readonly redis: RedisService,
    private readonly refreshScheduler: CrewScoreRefreshScheduler,
  ) {}

  onModuleInit(): void {
    this.refreshScheduler.setHandler((crewId) => this.refreshQueued(crewId));
  }

  /** Starts the `listed` backfill in the background; startup never waits on it. */
  onApplicationBootstrap(): void {
    void this.backfillListed().catch((error) =>
      this.logger.warn(`crew listed backfill failed: ${String(error)}`),
    );
  }

  /**
   * M11 deploy: rows written before M11 have no `listed`, so those crews stay
   * off the season board until something recomputes them. Recomputes each of
   * them once for the active season; a no-op once every row has `listed`.
   * One process runs it (Redis lock); a crew that fails is retried on the
   * next start.
   */
  async backfillListed(): Promise<number> {
    const season = await this.activeSeason();
    if (!season) return 0;

    const lockKey = `crew_listed_backfill:${season.seasonId}`;
    const token = `${process.pid}:${Date.now()}`;
    if (!(await this.redis.tryLock(lockKey, token, LISTED_BACKFILL_LOCK_MS))) {
      return 0;
    }
    let count = 0;
    try {
      let afterId: string | undefined;
      for (;;) {
        const page = await this.scoreRepo.listSeasonCrewIds(
          season.seasonId,
          afterId,
          SEASON_END_PAGE,
          { withoutListed: true },
        );
        if (page.length === 0) break;
        for (const row of page) {
          await this.refreshQuietly(row.crewId);
          count++;
        }
        afterId = page[page.length - 1].id;
      }
    } finally {
      await this.redis.unlock(lockKey, token);
    }
    if (count > 0) {
      this.logger.log(
        `CREW_LISTED_BACKFILL season=${season.seasonId} crews=${count}`,
      );
    }
    return count;
  }

  async ensure(crewId: string, seasonId: number): Promise<void> {
    await this.scoreRepo.ensure(crewId, seasonId);
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreRepo.deleteByCrewId(crewId);
  }

  /**
   * Settle hook (G01): a ranked match changed this player's season RXP and
   * match count, so their crew recomputes. The delta itself is not used: the
   * score is the average of the current members' season RXP (Crew System
   * R11). Queued and coalesced per crew (`CrewScoreRefreshScheduler`); when
   * the queue is unavailable it recomputes inline.
   */
  async addMatchRankXp(userId: string, rankXpDelta?: number): Promise<void> {
    void rankXpDelta;
    const crewId = await this.crewMemberService.findCrewIdByUserId(userId);
    if (!crewId) return;
    if (!(await this.refreshScheduler.enqueue(crewId))) {
      await this.recompute(crewId);
    }
  }

  /**
   * Queued refresh (BullMQ `crew-score`). A crew disbanded while the job
   * waited has no members left and is skipped; an error throws, so BullMQ
   * retries.
   */
  async refreshQueued(crewId: string): Promise<void> {
    const members = await this.crewMemberService.listMemberUserIds(crewId);
    if (members.length === 0) return;
    await this.recompute(crewId);
  }

  /** Roster changed (join, leave, kick). Never throws. */
  async refreshQuietly(crewId: string): Promise<void> {
    try {
      await this.recompute(crewId);
    } catch (error) {
      this.logger.warn(
        `crew score refresh failed crew=${crewId}: ${String(error)}`,
      );
    }
  }

  /**
   * Recomputes a crew's standing for the active season (or `season`) from
   * its current members, then grants any new season Tier emblems.
   */
  async recompute(
    crewId: string,
    season?: Season,
  ): Promise<MongoEntity<CrewSeasonScore> | null> {
    const target = season ?? (await this.activeSeason());
    if (!target) return null;

    const [memberIds, rules, rank] = await Promise.all([
      this.crewMemberService.listMemberUserIds(crewId),
      this.config.get('crew'),
      this.rankConfig.getActive(),
    ]);
    // M26d: QA test accounts stay members but never score for the crew.
    const testIds = await this.sources.testAccountIds(memberIds);
    const userIds = memberIds.filter((id) => !testIds.has(id));
    const now = new Date();
    const since = new Date(target.startDate);
    const until = new Date(
      Math.min(now.getTime() + 1, new Date(target.endDate).getTime()),
    );
    const [positions, matches] = await Promise.all([
      this.sources.rankPositions(userIds, target.seasonId),
      this.sources.rankedMatchCounts(userIds, since, until),
    ]);

    const result = crewSeasonScore(
      userIds.map((userId) => {
        const position = positions.get(userId);
        return {
          userId,
          rxp: position ? seasonLadderRxp(position, rank.ladder) : 0,
          matches: matches.get(userId) ?? 0,
        };
      }),
      rules.score.min_member_matches,
    );
    const tier = result.listed
      ? crewTierReached(result.score, rules.tier_thresholds)
      : 0;

    const row = await this.scoreRepo.writeStanding(
      crewId,
      target.seasonId,
      result,
      tier,
      now,
    );
    if (row && row.tiersEarned > 0) {
      await this.crewService.grantSeasonTiers(
        crewId,
        target.seasonId,
        row.tiersEarned,
      );
    }
    return row;
  }

  /** Current-season place for one crew. Null when it is not listed. */
  async getSeasonRank(crewId: string): Promise<number | null> {
    const ranks = await this.getSeasonRanks([crewId]);
    return ranks.get(crewId) ?? null;
  }

  /** Current-season place for each crew. Null when that crew is not listed. */
  async getSeasonRanks(crewIds: string[]): Promise<Map<string, number | null>> {
    const ranks = new Map<string, number | null>();
    if (crewIds.length === 0) return ranks;

    const season = await this.activeSeason();
    if (!season) {
      for (const crewId of crewIds) ranks.set(crewId, null);
      return ranks;
    }

    await Promise.all(
      crewIds.map(async (crewId) => {
        const standing = await this.scoreRepo.rankOf(season.seasonId, crewId);
        ranks.set(crewId, standing?.rank ?? null);
      }),
    );

    return ranks;
  }

  /** Seasonal crew board: listed crews only, position only. No all-time list. */
  async getLeaderboard(
    userId: string,
    limit = 50,
    page = 0,
  ): Promise<{ data: CrewLeaderboard }> {
    const [season, lang, rules, myCrewId] = await Promise.all([
      this.rankSeasons.seasonAt(),
      this.gameSettingService.getUserLang(userId),
      this.crewConfigService.getActive(),
      this.crewMemberService.findCrewIdByUserId(userId),
    ]);
    const maxMembers = rules?.maxMembers ?? 0;
    const endDate = toIso(season.endDate);
    if (!endDate) {
      throw new NotFoundException('No active season found');
    }

    const [scores, rankedCrews] = await Promise.all([
      this.scoreRepo.findPage(season.seasonId, page * limit, limit),
      this.scoreRepo.countListed(season.seasonId),
    ]);
    const cards = await this.crewService.findCardsByIds(
      scores.map((score) => String(score.crewId)),
    );
    const cardById = new Map(cards.map((card) => [card.id, card]));

    const rows = scores.flatMap((score, index): CrewLeaderboardRow[] => {
      const crew = cardById.get(String(score.crewId));
      if (!crew) return [];
      const isMine = crew.id === myCrewId;
      return [
        {
          id: crew.id,
          name: crew.name,
          isMine,
          rank: page * limit + index + 1,
          // Crew #11 "position only" (Ashish 2026-12-03 Crew #1): only the
          // Captain's own crew carries its score.
          ...(isMine ? { score: score.score } : {}),
          tag: crew.tag,
          emblemId: crew.emblemId,
          memberCount: crew.memberCount,
        },
      ];
    });

    return {
      data: {
        season: {
          seasonId: season.seasonId,
          name: this.seasonName(season.name, lang),
          endDate,
        },
        maxMembers,
        rankedCrews,
        rows,
      },
    };
  }

  /** Season place, score, qualified members and Tier progress for the crew home. */
  async getCrewSeasonSummary(
    userId: string,
    crewId: string,
  ): Promise<CrewSeasonSummary> {
    const rules = await this.config.get('crew');
    const season = await this.activeSeason();
    const standing: CrewStanding = {
      season: null,
      listed: false,
      qualifiedCount: 0,
      minQualifiedMembers: CREW_MIN_QUALIFIED_MEMBERS,
      minMemberMatches: rules.score.min_member_matches,
      rankedCrews: 0,
      tierReached: 0,
      tierThresholds: [...rules.tier_thresholds],
      nextTierScore: rules.tier_thresholds[0] ?? null,
    };
    const empty: CrewSeasonSummary = {
      rank: null,
      score: 0,
      gapToAbove: 0,
      above: null,
      contributors: [],
      standing,
      memberSeason: new Map(),
    };
    if (!season) return empty;

    const lang = await this.gameSettingService.getUserLang(userId);
    standing.season = this.seasonView(season, lang);

    let row = await this.scoreRepo.findRow(season.seasonId, crewId);
    const computedAt = row?.computedAt ? new Date(row.computedAt).getTime() : 0;
    if (!row || Date.now() - computedAt > STALE_MS) {
      row = (await this.recompute(crewId, season)) ?? row;
    }
    if (!row) return empty;

    const [place, rankedCrews] = await Promise.all([
      this.scoreRepo.rankOf(season.seasonId, crewId),
      this.scoreRepo.countListed(season.seasonId),
    ]);
    const tierReached = row.tiersEarned ?? 0;
    standing.listed = row.listed;
    standing.qualifiedCount = row.qualifiedCount ?? 0;
    standing.rankedCrews = rankedCrews;
    standing.tierReached = tierReached;
    standing.nextTierScore = rules.tier_thresholds[tierReached] ?? null;

    const memberSeason = new Map<string, CrewMemberSeasonView>(
      row.contributors.map((c) => [
        String(c.userId),
        { rxp: c.score, matches: c.matches ?? 0, qualified: !!c.qualified },
      ]),
    );

    const [above, contributors] = await Promise.all([
      place
        ? this.crewAbove(place.rank, place.aboveCrewId, place.aboveScore)
        : Promise.resolve(null),
      this.contributors(row, userId, lang),
    ]);

    return {
      rank: place?.rank ?? null,
      score: row.score,
      gapToAbove:
        place && place.aboveScore !== null
          ? Math.max(0, place.aboveScore - place.score)
          : 0,
      above,
      contributors,
      standing,
      memberSeason,
    };
  }

  /** This season's stored row (Progress tab). Null without an active season. */
  async getActiveRow(crewId: string): Promise<{
    season: number;
    row: MongoEntity<CrewSeasonScore> | null;
  } | null> {
    const season = await this.activeSeason();
    if (!season) return null;
    return {
      season: season.seasonId,
      row: await this.scoreRepo.findRow(season.seasonId, crewId),
    };
  }

  /**
   * Season end (Crew System R15): recompute every crew of each ended season
   * once more, then stamp the Top 10. Safe to re-run.
   */
  async runEndedSeasons(at = new Date()): Promise<CrewSeasonEndResult[]> {
    const out: CrewSeasonEndResult[] = [];
    for (const seasonId of await this.scoreRepo.unfinishedSeasonIds()) {
      out.push(await this.runSeasonEnd(seasonId, at));
    }
    return out;
  }

  async runSeasonEnd(
    seasonId: number,
    at = new Date(),
  ): Promise<CrewSeasonEndResult> {
    const season = await this.rankSeasons.bySeasonId(seasonId);
    if (season.endsAt > at) {
      return { seasonId, status: 'not_ended' };
    }

    const lockKey = `crew_season_end:${seasonId}`;
    const token = `${process.pid}:${Date.now()}`;
    if (!(await this.redis.tryLock(lockKey, token, SEASON_END_LOCK_MS))) {
      return { seasonId, status: 'busy' };
    }
    try {
      let afterId: string | undefined;
      for (;;) {
        const page = await this.scoreRepo.listSeasonCrewIds(
          seasonId,
          afterId,
          SEASON_END_PAGE,
        );
        if (page.length === 0) break;
        for (const row of page) {
          await this.recompute(row.crewId, season);
        }
        afterId = page[page.length - 1].id;
      }

      const top = await this.scoreRepo.findPage(
        seasonId,
        0,
        CREW_TOP_STAMP_PLACES,
      );
      for (const [index, row] of top.entries()) {
        const crewId = String(row.crewId);
        await this.scoreRepo.setFinalPlace(seasonId, crewId, index + 1);
        await this.crewService.addTopStamp(crewId, seasonId, index + 1);
      }
      await this.scoreRepo.finishSeason(seasonId, at);
      this.logger.log(
        `CREW_SEASON_END season=${seasonId} stamped=${top.length}`,
      );
      return { seasonId, status: 'done', stamped: top.length };
    } finally {
      await this.redis.unlock(lockKey, token);
    }
  }

  /** The current rank season (`season_calendar`; never an ended season). */
  private async activeSeason(): Promise<Season | null> {
    return this.rankSeasons.seasonAt();
  }

  private seasonView(season: Season, lang: Language): CrewLeaderboardSeason {
    return {
      seasonId: season.seasonId,
      name: this.seasonName(season.name, lang),
      endDate: toIso(season.endDate) ?? '',
    };
  }

  private seasonName(name: LocalizedText | undefined, lang: Language): string {
    if (!name) return '';
    return this.localizationService.translate(name, lang) ?? '';
  }

  private async crewAbove(
    rank: number,
    aboveCrewId: string | null,
    aboveScore: number | null,
  ): Promise<CrewSeasonAbove | null> {
    if (!aboveCrewId || aboveScore === null || rank <= 1) return null;

    const cards = await this.crewService.findCardsByIds([aboveCrewId]);
    const crew = cards[0];
    if (!crew) return null;

    // Position only (Crew #11): the crew above shows no score.
    return {
      rank: rank - 1,
      name: crew.name,
      tag: crew.tag,
    };
  }

  /** Top 5 qualified members by season RXP. */
  private async contributors(
    row: MongoEntity<CrewSeasonScore>,
    viewerUserId: string,
    lang: Language,
  ): Promise<CrewSeasonContributor[]> {
    const rows = row.contributors
      .filter((c) => c.qualified)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    const userIds = rows.map((r) => String(r.userId));
    const [profiles, identities, memberships] = await Promise.all([
      this.userService.getUsersWithEqpInventory(userIds, lang),
      this.userService.findIdentityByIds(userIds),
      this.crewMemberService.findByUserIds(userIds),
    ]);

    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const playerByUser = new Map(
      identities.map((identity) => [identity.userId, identity.playerId]),
    );
    const roleByUser = new Map(
      memberships.map((member) => [String(member.userId), member.role]),
    );

    return rows.flatMap((r, index) => {
      const userId = String(r.userId);
      const playerId = playerByUser.get(userId);
      const player = playerId ? profileByPlayer.get(playerId) : undefined;
      if (!player) return [];

      const role = roleByUser.get(userId);
      return [
        {
          rank: index + 1,
          score: r.score,
          isMe: userId === viewerUserId,
          id: player.id,
          first_name: player.first_name,
          avatar_id: player.avatar_id,
          equipped_avatarFrame: player.equipped_avatarFrame,
          equipped_nameFrame: player.equipped_nameFrame,
          ...identityIds(player), // user report 2026-12-03 (SOC-15 top members)
          equipped_title: titleAssetId(player.equipped_title),
          role: role === undefined ? '' : CREW_ROLE_NAME[role],
        },
      ];
    });
  }
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function titleAssetId(title: Record<number, string> | undefined): number {
  if (!title) return 0;
  const key = Object.keys(title)[0];
  if (key === undefined) return 0;
  const id = Number(key);
  return Number.isFinite(id) ? id : 0;
}
