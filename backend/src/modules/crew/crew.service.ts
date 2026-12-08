import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MongoEntity } from '@/types/common.type';
import { CrewConfigService } from '../crew-config/crew-config.service';
import { CrewConfigView } from '../crew-config/types/crew-config.type';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { GameApiService } from '../game-api/game-api.service';
import { RedisService } from '../redis/redis.service';
import { SeasonService } from '../season/season.service';
import { UserService } from '../user/user.service';
import { CrewMemberAction, CreateCrewDto, UpdateCrewDto } from './dto/crew.dto';
import { CrewRepository } from './repositories/crew.repository';
import { Crew } from './schemas/crew.schema';
import {
  CrewDetailDoc,
  CrewFindAllRes,
  CrewListDoc,
  CrewMemberDoc,
} from './types/crew.type';

/**
 * DriftGame's admin crew routes. Creating a crew, deleting one and removing a
 * member change crew membership, so the game's crew service makes them and
 * sends EV-025 `social_event` with source `admin` (Ashish FINAL 2026-12-08:
 * the server sends every membership change; no GA4 sender here).
 */
const GAME_CREW = '/crew/admin';

@Injectable()
export class CrewService {
  constructor(
    private readonly crewRepo: CrewRepository,
    private readonly crewConfigService: CrewConfigService,
    private readonly crewMemberService: CrewMemberService,
    private readonly crewSeasonScoreService: CrewSeasonScoreService,
    private readonly seasonService: SeasonService,
    private readonly userService: UserService,
    private readonly redisService: RedisService,
    private readonly game: GameApiService,
  ) {}

  async findAll(limit = 10, page = 0): Promise<CrewFindAllRes> {
    return this.search(undefined, limit, page);
  }

  async search(
    text: string | undefined,
    limit = 10,
    page = 0,
  ): Promise<CrewFindAllRes> {
    const safeLimit = Number(limit) > 0 ? Number(limit) : 10;
    const safePage = Number(page) >= 0 ? Number(page) : 0;
    const result = await this.crewRepo.search(text, safeLimit, safePage);
    const seasonId = await this.seasonService.findActiveSeasonId();

    const data = await Promise.all(
      result.data.map((crew) => this.toListDoc(crew, seasonId)),
    );
    const rules = await this.crewConfigService.getActive();

    return {
      data,
      total: result.total,
      page: safePage,
      limit: safeLimit,
      emblemIds: rules?.emblemIds ?? [],
    };
  }

  async findById(id: string): Promise<{ data: CrewDetailDoc }> {
    const crew = await this.requireCrew(id);
    const rules = await this.activeRules();
    const seasonId = await this.seasonService.findActiveSeasonId();
    const list = await this.toListDoc(crew, seasonId);
    const members = await this.listMembers(id);

    return {
      data: {
        ...list,
        maxMembers: rules.maxMembers,
        maxOfficers: rules.maxOfficers,
        emblemIds: rules.emblemIds,
        members,
      },
    };
  }

  async getSummary(id: string): Promise<{ id: string; name: string }> {
    const crew = await this.requireCrew(id);
    return { id: String(crew._id), name: crew.name };
  }

  /** Create with a leader: the game checks and saves it (EV-025 crew_create). */
  async create(dto: CreateCrewDto, authorization: string | undefined) {
    const res = await this.game.post<{ message?: string; id: string }>(
      GAME_CREW,
      authorization,
      dto,
    );
    return { message: 'Crew created successfully', id: res.id };
  }

  async update(
    id: string,
    dto: UpdateCrewDto,
    authorization: string | undefined,
  ) {
    if (dto.playerId && dto.memberAction === CrewMemberAction.REMOVE) {
      // The game removes the member (EV-025 crew_kick) and clears its caches.
      await this.game.delete(
        `${GAME_CREW}/${encodeURIComponent(id)}/members/${encodeURIComponent(dto.playerId)}`,
        authorization,
      );
      return { message: 'Crew member updated successfully' };
    }
    const crew = await this.requireCrew(id);
    if (dto.playerId && dto.memberAction !== undefined) {
      await this.applyMemberAction(crew, dto.playerId, dto.memberAction);
      await this.deleteCrewCache(id);
      return { message: 'Crew member updated successfully' };
    }

    if (
      dto.name === undefined &&
      dto.tag === undefined &&
      dto.emblemId === undefined &&
      dto.visibility === undefined
    ) {
      throw new BadRequestException('No crew fields to update');
    }

    const rules = await this.activeRules();
    const patch: Partial<
      Pick<Crew, 'name' | 'nameLower' | 'tag' | 'emblemId' | 'visibility'>
    > = {};

    if (dto.name !== undefined) {
      const name = dto.name.trim().replace(/\s+/g, ' ');
      const nameLower = name.toLowerCase();
      this.assertName(name, rules);
      if (await this.crewRepo.nameTaken(nameLower, id)) {
        throw new BadRequestException('Crew name is already taken');
      }
      patch.name = name;
      patch.nameLower = nameLower;
    }

    if (dto.tag !== undefined) {
      const tag = dto.tag.toUpperCase();
      this.assertTag(tag, rules);
      if (await this.crewRepo.tagTaken(tag, id)) {
        throw new ConflictException('Crew tag is already taken');
      }
      patch.tag = tag;
    }

    if (dto.emblemId !== undefined) {
      patch.emblemId = dto.emblemId;
    }

    if (dto.visibility !== undefined) {
      patch.visibility = dto.visibility;
    }

    await this.crewRepo.updateById(id, patch);
    await this.deleteCrewCache(id);
    return { message: 'Crew updated successfully' };
  }

  /** The game deletes the crew and what it owns (EV-025 crew_disband per member). */
  async deleteById(id: string, authorization: string | undefined) {
    await this.game.delete(
      `${GAME_CREW}/${encodeURIComponent(id)}`,
      authorization,
    );
    return { message: 'Crew deleted successfully' };
  }

  /** Promote / make leader (no membership change); REMOVE goes to the game in `update`. */
  private async applyMemberAction(
    crew: MongoEntity<Crew>,
    playerId: string,
    action: CrewMemberAction,
  ) {
    const crewId = String(crew._id);
    const target = await this.userService.findByPlayerId(playerId);
    const targetId = String(target._id);
    const membership = await this.crewMemberService.findByUserId(targetId);

    if (!membership || String(membership.crewId) !== crewId) {
      throw new BadRequestException('Player is not in this crew');
    }

    if (action === CrewMemberAction.PROMOTE) {
      if (membership.role !== CrewRole.MEMBER) {
        throw new BadRequestException('Only a member can be promoted');
      }
      const rules = await this.activeRules();
      const officers = await this.crewMemberService.countOfficers(crewId);
      if (officers >= rules.maxOfficers) {
        throw new BadRequestException('Officer limit reached');
      }
      await this.crewMemberService.setRole(targetId, CrewRole.OFFICER);
      return;
    }

    if (action === CrewMemberAction.MAKE_LEADER) {
      if (targetId === String(crew.leaderId)) {
        throw new BadRequestException('That player is already the leader');
      }
      const previousLeaderId = String(crew.leaderId);
      await this.crewMemberService.setRole(targetId, CrewRole.LEADER);
      await this.crewMemberService.setRole(previousLeaderId, CrewRole.MEMBER);
      await this.crewRepo.setLeaderId(crewId, targetId);
    }
  }

  private async listMembers(crewId: string): Promise<CrewMemberDoc[]> {
    const rows = await this.crewMemberService.listByCrew(crewId);
    return Promise.all(
      rows.map(async (row) => {
        const user = await this.userService.findById(String(row.userId));
        return {
          userId: String(row.userId),
          playerId: user.data.playerId,
          firstName: user.data.firstName,
          lastName: user.data.lastName,
          role: row.role,
          liveStatus: user.data.liveStatus,
        };
      }),
    );
  }

  private async toListDoc(
    crew: MongoEntity<Crew>,
    seasonId: number | null,
  ): Promise<CrewListDoc> {
    const id = String(crew._id);
    const leader = await this.userService.findById(String(crew.leaderId));
    const seasonScore =
      seasonId === null
        ? null
        : await this.crewSeasonScoreService.findScore(id, seasonId);

    return {
      id,
      name: crew.name,
      tag: crew.tag,
      emblemId: crew.emblemId,
      visibility: crew.visibility,
      crewCode: crew.crewCode,
      leaderId: String(crew.leaderId),
      leaderName:
        `${leader.data.firstName ?? ''} ${leader.data.lastName ?? ''}`.trim(),
      memberCount: crew.memberCount,
      seasonScore,
      createdAt: crew.createdAt,
      updatedAt: crew.updatedAt,
    };
  }

  private async requireCrew(id: string): Promise<MongoEntity<Crew>> {
    const crew = await this.crewRepo.findById(id.trim());
    if (!crew) {
      throw new NotFoundException('Crew not found');
    }
    return crew;
  }

  private async activeRules(): Promise<CrewConfigView> {
    const rules = await this.crewConfigService.getActive();
    if (!rules) {
      throw new BadRequestException('Crew config is not available');
    }
    return rules;
  }

  private assertName(name: string, rules: CrewConfigView) {
    if (
      name.length < rules.nameMinLength ||
      name.length > rules.nameMaxLength
    ) {
      throw new BadRequestException(
        `Crew name must be ${rules.nameMinLength}-${rules.nameMaxLength} characters`,
      );
    }
  }

  private assertTag(tag: string, rules: CrewConfigView) {
    if (tag.length < rules.tagMinLength || tag.length > rules.tagMaxLength) {
      throw new BadRequestException(
        `Crew tag must be ${rules.tagMinLength}-${rules.tagMaxLength} letters or numbers`,
      );
    }
  }

  /** Same keys DriftGame uses: the stable card/roles key plus en/ar views. */
  private async deleteCrewCache(crewId: string) {
    await Promise.all([
      this.redisService.del(`crewData:${crewId}`),
      this.redisService.delLangKeys(`crewData:${crewId}`),
    ]);
  }
}
