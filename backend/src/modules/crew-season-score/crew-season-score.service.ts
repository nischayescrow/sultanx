import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';
import { SeasonService } from '../season/season.service';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewService } from '../crew/crew.service';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';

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
  ) {}

  async ensure(crewId: string, seasonId: number): Promise<void> {
    await this.scoreRepo.ensure(crewId, seasonId);
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.scoreRepo.deleteByCrewId(crewId);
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

  /** Seasonal crew board. No all-time list. */
  async getLeaderboard(userId: string, limit = 50, page = 0) {
    const { data: seasons } = await this.seasonService.findActive();
    const season = seasons[0];
    if (!season) {
      return { data: { seasonId: null, rows: [], me: null, contributors: [] } };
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
          rank: page * limit + index + 1,
          score: score.score,
          crew,
        },
      ];
    });

    const myCrewId = await this.crewMemberService.findCrewIdByUserId(userId);
    const me = myCrewId
      ? await this.myRow(season.seasonId, myCrewId, userId)
      : null;

    return {
      data: {
        seasonId: season.seasonId,
        rows,
        me,
      },
    };
  }

  private async myRow(seasonId: number, crewId: string, userId: string) {
    const standing = await this.scoreRepo.rankOf(seasonId, crewId);
    if (!standing) return null;

    const [cards, contributors, lang] = await Promise.all([
      this.crewService.findCardsByIds([crewId]),
      this.scoreRepo.topContributors(seasonId, crewId, 5),
      this.gameSettingService.getUserLang(userId),
    ]);

    const profiles = await this.userService.getUsersWithEqpInventory(
      contributors.map((row) => String(row.userId)),
      lang,
    );
    const identities = await this.userService.findIdentityByIds(
      contributors.map((row) => String(row.userId)),
    );
    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const playerByUser = new Map(
      identities.map((identity) => [identity.userId, identity.playerId]),
    );

    const gap =
      standing.aboveScore === null
        ? 0
        : Math.max(0, standing.aboveScore - standing.score);

    return {
      rank: standing.rank,
      score: standing.score,
      gapToAbove: gap,
      crew: cards[0] ?? null,
      contributors: contributors.flatMap((row, index) => {
        const playerId = playerByUser.get(String(row.userId));
        const player = playerId ? profileByPlayer.get(playerId) : undefined;
        if (!player) return [];
        return [{ rank: index + 1, score: row.score, player }];
      }),
    };
  }
}
