import {
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';
import { SeasonService } from '../season/season.service';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewService } from '../crew/crew.service';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CrewConfigService } from '../crew-config/crew-config.service';
import { LocalizationService } from '../localization/localization.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import {
  CrewLeaderboard,
  CrewSeasonAbove,
  CrewSeasonContributor,
  CrewSeasonSummary,
} from '../crew/types/crew.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedText } from '../localization/schema/localizedText.schema';

const CREW_ROLE_NAME: Record<CrewRole, string> = {
  [CrewRole.LEADER]: 'Leader',
  [CrewRole.OFFICER]: 'Officer',
  [CrewRole.MEMBER]: 'Member',
};

@Injectable()
export class CrewSeasonScoreService {
  constructor(
    private readonly scoreRepo: CrewSeasonScoreRepository,
    @Inject(forwardRef(() => SeasonService))
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(forwardRef(() => CrewService))
    private readonly crewService: CrewService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewConfigService: CrewConfigService,
    private readonly localizationService: LocalizationService,
  ) {}

  async ensure(crewId: string, seasonId: number): Promise<void> {
    await this.scoreRepo.ensure(crewId, seasonId);
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreRepo.deleteByCrewId(crewId);
  }

  /**
   * Add the match RankXP delta for a player who is in a crew right now.
   * Joining or leaving does not change the crew score.
   * Losses reduce it, and the total never goes below 0.
   */
  async addMatchRankXp(userId: string, rankXpDelta: number): Promise<void> {
    if (!Number.isFinite(rankXpDelta) || rankXpDelta === 0) return;

    const crewId = await this.crewMemberService.findCrewIdByUserId(userId);
    if (!crewId) return;

    const { data } = await this.seasonService.findActive();
    const season = data[0];
    if (!season) return;

    const rules = await this.crewConfigService.getActive();
    const cap = rules?.memberSeasonRankXpCap ?? 0;

    await this.scoreRepo.addContributorRankXp(
      crewId,
      season.seasonId,
      userId,
      rankXpDelta,
      cap,
    );
  }

  /** Current-season place for one crew. Null when there is no active season score. */
  async getSeasonRank(crewId: string): Promise<number | null> {
    const ranks = await this.getSeasonRanks([crewId]);
    return ranks.get(crewId) ?? null;
  }

  /**
   * Current-season place for each crew, using the same count as `rankOf`.
   * Null when that crew has no score this season.
   */
  async getSeasonRanks(crewIds: string[]): Promise<Map<string, number | null>> {
    const ranks = new Map<string, number | null>();
    if (crewIds.length === 0) return ranks;

    const { data } = await this.seasonService.findActive();
    const season = data[0];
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

  /** Seasonal crew board for the leaderboard list. No all-time list. */
  async getLeaderboard(
    userId: string,
    limit = 50,
    page = 0,
  ): Promise<{ data: CrewLeaderboard }> {
    const [season, lang, rules, myCrewId] = await Promise.all([
      this.seasonService.requireActiveSeason(),
      this.gameSettingService.getUserLang(userId),
      this.crewConfigService.getActive(),
      this.crewMemberService.findCrewIdByUserId(userId),
    ]);
    const maxMembers = rules?.maxMembers ?? 0;
    const endDate = toIso(season.endDate);
    if (!endDate) {
      throw new NotFoundException('No active season found');
    }

    const scores = await this.scoreRepo.findPage(
      season.seasonId,
      page * limit,
      limit,
    );
    const cards = await this.crewService.findCardsByIds(
      scores.map((score) => String(score.crewId)),
    );
    const cardById = new Map(cards.map((card) => [card.id, card]));

    const rows = scores.flatMap((score, index) => {
      const crew = cardById.get(String(score.crewId));
      if (!crew) return [];
      return [
        {
          id: crew.id,
          name: crew.name,
          isMine: crew.id === myCrewId,
          rank: page * limit + index + 1,
          score: score.score,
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
        rows,
      },
    };
  }

  /** Season rank, score, gap, and top contributors for the crew home panel. */
  async getCrewSeasonSummary(
    userId: string,
    crewId: string,
  ): Promise<CrewSeasonSummary> {
    const empty: CrewSeasonSummary = {
      rank: null,
      score: 0,
      gapToAbove: 0,
      above: null,
      contributors: [],
    };

    const { data: seasons } = await this.seasonService.findActive();
    const season = seasons[0];
    if (!season) return empty;

    const standing = await this.scoreRepo.rankOf(season.seasonId, crewId);
    if (!standing) return empty;

    const [above, contributors] = await Promise.all([
      this.crewAbove(standing.rank, standing.aboveCrewId, standing.aboveScore),
      this.contributors(season.seasonId, crewId, userId),
    ]);

    const gap =
      standing.aboveScore === null
        ? 0
        : Math.max(0, standing.aboveScore - standing.score);

    return {
      rank: standing.rank,
      score: standing.score,
      gapToAbove: gap,
      above,
      contributors,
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

    return {
      rank: rank - 1,
      name: crew.name,
      tag: crew.tag,
      score: aboveScore,
    };
  }

  private async contributors(
    seasonId: number,
    crewId: string,
    viewerUserId: string,
  ): Promise<CrewSeasonContributor[]> {
    const [rows, lang] = await Promise.all([
      this.scoreRepo.topContributors(seasonId, crewId, 5),
      this.gameSettingService.getUserLang(viewerUserId),
    ]);
    const userIds = rows.map((row) => String(row.userId));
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

    return rows.flatMap((row, index) => {
      const userId = String(row.userId);
      const playerId = playerByUser.get(userId);
      const player = playerId ? profileByPlayer.get(playerId) : undefined;
      if (!player) return [];

      const role = roleByUser.get(userId);
      return [
        {
          rank: index + 1,
          score: row.score,
          isMe: userId === viewerUserId,
          id: player.id,
          first_name: player.first_name,
          avatar_id: player.avatar_id,
          equipped_avatarFrame: player.equipped_avatarFrame,
          equipped_nameFrame: player.equipped_nameFrame,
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
