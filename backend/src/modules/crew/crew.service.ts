import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { CrewRepository } from './repositories/crew.repository';
import { CreateCrewDto, UpdateCrewDto } from './dto/crew.dto';
import {
  CachedCrewDetail,
  CachedCrewMember,
  CrewCard,
  CrewDetail,
  CrewDetailMember,
  CrewJoinState,
  CrewSearchResult,
} from './types/crew.type';
import {
  parseCrewFieldQuery,
  pickCrewFields,
  UnknownCrewFieldError,
} from './crew.fields';
import { RedisService } from '../redis/redis.service';
import { Crew } from './schemas/crew.schema';
import { MongoEntity } from '@/types/common.type';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { SeasonService } from '../season/season.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CrewJoinRequestService } from '../crew-join-request/crew-join-request.service';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { CrewConfigService } from '../crew-config/crew-config.service';
import { CrewConfigView } from '../crew-config/types/crew-config.type';
import { UserService } from '../user/user.service';

const SEARCH_LIMIT = 100;

@Injectable()
export class CrewService {
  constructor(
    private readonly crewRepo: CrewRepository,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(forwardRef(() => CrewJoinRequestService))
    private readonly crewJoinRequestService: CrewJoinRequestService,
    @Inject(forwardRef(() => CrewSeasonScoreService))
    private readonly crewSeasonScoreService: CrewSeasonScoreService,
    private readonly seasonService: SeasonService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewConfigService: CrewConfigService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async create(userId: string, dto: CreateCrewDto) {
    const existing = await this.crewMemberService.findCrewIdByUserId(userId);
    if (existing) {
      throw new ConflictException('You are already in a crew');
    }

    const rules = await this.activeRules();
    const name = dto.name.trim().replace(/\s+/g, ' ');
    const nameLower = name.toLowerCase();
    const tag = dto.tag.toUpperCase();
    this.assertName(name, rules);
    this.assertTag(tag, rules);
    this.assertEmblem(dto.emblemId, rules);

    if (await this.crewRepo.nameTaken(nameLower)) {
      throw new ConflictException('Crew name is already taken');
    }
    if (await this.crewRepo.tagTaken(tag)) {
      throw new ConflictException('Crew tag is already taken');
    }

    const crewCode = await this.makeCrewCode();
    const crew = await this.crewRepo.create({
      name,
      nameLower,
      tag,
      emblemId: dto.emblemId,
      visibility: dto.visibility,
      crewCode,
      leaderId: userId,
      memberCount: 1,
    });

    try {
      await this.crewMemberService.addLeader(String(crew._id), userId);
      const seasonId = await this.activeSeasonId();
      if (seasonId !== null) {
        await this.crewSeasonScoreService.ensure(String(crew._id), seasonId);
      }
    } catch (error) {
      await this.crewMemberService.deleteByCrewId(String(crew._id));
      await this.crewRepo.deleteById(String(crew._id));
      throw error;
    }

    const lang = await this.gameSettingService.getUserLang(userId);
    return {
      message: this.localService.translateByI18(
        'common.CrewCreatedSuccessfully',
        lang,
      ),
      data: await this.toDetail(crew, userId, rules),
    };
  }

  /** Public directory for the search screen. At most the first 100 matches. */
  async search(
    viewerUserId: string,
    q?: string,
  ): Promise<{ data: CrewSearchResult }> {
    const [crews, rules] = await Promise.all([
      this.crewRepo.searchPublic(q, SEARCH_LIMIT),
      this.crewConfigService.getActive(),
    ]);
    const maxMembers = rules?.maxMembers ?? 0;

    if (crews.length === 0) {
      return { data: { maxMembers, rows: [] } };
    }

    const crewIds = crews.map((crew) =>
      String((crew as MongoEntity<Crew>)._id),
    );
    const leaderIds = [...new Set(crews.map((crew) => String(crew.leaderId)))];

    const [leaderNames, seasonRanks, requestedCrewIds] = await Promise.all([
      this.userService.findFirstNamesByIds(leaderIds),
      this.crewSeasonScoreService.getSeasonRanks(crewIds),
      this.crewJoinRequestService.pendingRequestCrewIds(viewerUserId),
    ]);

    return {
      data: {
        maxMembers,
        rows: crews.map((crew) => {
          const doc = crew as MongoEntity<Crew>;
          const id = String(doc._id);
          return {
            id,
            name: doc.name,
            tag: doc.tag,
            emblemId: doc.emblemId,
            leaderName: leaderNames.get(String(doc.leaderId)) ?? '',
            memberCount: doc.memberCount,
            seasonRank: seasonRanks.get(id) ?? null,
            joinState: this.joinState(
              doc.memberCount,
              maxMembers,
              requestedCrewIds.has(id),
            ),
          };
        }),
      },
    };
  }

  /** Client crew snapshot. Redis holds the full payload; `fields` picks a subset. */
  async findById(viewerUserId: string, id: string, fields?: string) {
    let requested: Set<string> | null;
    try {
      requested = parseCrewFieldQuery(fields);
    } catch (error) {
      if (error instanceof UnknownCrewFieldError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    const lang = await this.gameSettingService.getUserLang(viewerUserId);
    const cacheKey = `crewData:${id}:lang:${lang}`;
    const cachedRaw = await this.redisService.get(cacheKey);

    let full: CrewDetail;
    if (cachedRaw) {
      full = this.toViewerDetail(
        JSON.parse(cachedRaw) as CachedCrewDetail,
        viewerUserId,
      );
    } else {
      const crew = await this.crewRepo.findById(id);
      if (!crew) {
        throw new NotFoundException('Crew not found');
      }

      const rules = await this.crewConfigService.getActive();
      const cached = await this.toCachedDetail(crew, viewerUserId, rules);
      await this.redisService.set(cacheKey, cached);
      full = this.toViewerDetail(cached, viewerUserId);
    }

    return {
      data: requested ? pickCrewFields(full, requested) : full,
    };
  }

  async update(userId: string, crewId: string, dto: UpdateCrewDto) {
    await this.requireLeader(userId, crewId);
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
      this.assertName(name, rules);
      const nameLower = name.toLowerCase();
      if (await this.crewRepo.nameTaken(nameLower, crewId)) {
        throw new ConflictException('Crew name is already taken');
      }
      patch.name = name;
      patch.nameLower = nameLower;
    }

    if (dto.tag !== undefined) {
      const tag = dto.tag.toUpperCase();
      this.assertTag(tag, rules);
      if (await this.crewRepo.tagTaken(tag, crewId)) {
        throw new ConflictException('Crew tag is already taken');
      }
      patch.tag = tag;
    }

    if (dto.emblemId !== undefined) {
      this.assertEmblem(dto.emblemId, rules);
      patch.emblemId = dto.emblemId;
    }
    if (dto.visibility !== undefined) patch.visibility = dto.visibility;

    const updated = await this.crewRepo.updateById(crewId, patch);
    if (!updated) {
      throw new NotFoundException('Crew not found');
    }

    await this.deleteCrewCache(crewId);

    const lang = await this.gameSettingService.getUserLang(userId);
    return {
      message: this.localService.translateByI18(
        'common.CrewUpdatedSuccessfully',
        lang,
      ),
      data: this.toCard(updated),
    };
  }

  async remove(userId: string, crewId: string) {
    await this.requireLeader(userId, crewId);
    await this.crewMemberService.deleteByCrewId(crewId);
    await this.crewJoinRequestService.deleteByCrewId(crewId);
    await this.crewSeasonScoreService.deleteByCrewId(crewId);
    await this.crewRepo.deleteById(crewId);
    await this.deleteCrewCache(crewId);

    const lang = await this.gameSettingService.getUserLang(userId);
    return {
      message: this.localService.translateByI18(
        'common.CrewDeletedSuccessfully',
        lang,
      ),
    };
  }

  async findRecord(id: string) {
    return await this.crewRepo.findById(id);
  }

  async incrementMemberCount(crewId: string) {
    const updated = await this.crewRepo.incrementMemberCount(crewId);
    await this.deleteCrewCache(crewId);
    return updated;
  }

  async clearDetailCache(crewId: string) {
    await this.deleteCrewCache(crewId);
  }

  async findCardsByIds(ids: string[]): Promise<CrewCard[]> {
    const crews = await this.crewRepo.findByIds(ids);
    return crews.map((crew) => this.toCard(crew));
  }

  private async requireLeader(userId: string, crewId: string) {
    const crew = await this.crewRepo.findById(crewId);
    if (!crew) {
      throw new NotFoundException('Crew not found');
    }

    const membership = await this.crewMemberService.findByUserId(userId);
    if (
      !membership ||
      String(membership.crewId) !== crewId ||
      membership.role !== CrewRole.LEADER
    ) {
      throw new ForbiddenException('Only the crew leader can do this');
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

  private assertEmblem(emblemId: number, rules: CrewConfigView) {
    if (!rules.emblemIds.includes(emblemId)) {
      throw new BadRequestException('Emblem is not available');
    }
  }

  private async activeSeasonId(): Promise<number | null> {
    const { data } = await this.seasonService.findActive();
    return data[0]?.seasonId ?? null;
  }

  private async makeCrewCode(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const crewCode = `CR-${randomInt(10000, 100000)}`;
      if (!(await this.crewRepo.codeTaken(crewCode))) {
        return crewCode;
      }
    }
    throw new ConflictException('Could not assign a crew code');
  }

  private async deleteCrewCache(crewId: string) {
    await this.redisService.delLangKeys(`crewData:${crewId}`);
  }

  private async toDetail(
    crew: MongoEntity<Crew> | Crew,
    viewerUserId: string,
    rules: CrewConfigView | null,
  ): Promise<CrewDetail> {
    const cached = await this.toCachedDetail(crew, viewerUserId, rules);
    return this.toViewerDetail(cached, viewerUserId);
  }

  private async toCachedDetail(
    crew: MongoEntity<Crew> | Crew,
    viewerUserId: string,
    rules: CrewConfigView | null,
  ): Promise<CachedCrewDetail> {
    const doc = crew as MongoEntity<Crew>;
    const crewId = String(doc._id);
    const [roster, seasonRank] = await Promise.all([
      this.crewMemberService.listDetailMembers(crewId, viewerUserId),
      this.crewSeasonScoreService.getSeasonRank(crewId),
    ]);

    return {
      id: crewId,
      name: doc.name,
      tag: doc.tag,
      emblemId: doc.emblemId,
      visibility: doc.visibility,
      crewCode: doc.crewCode,
      memberCount: doc.memberCount,
      maxMembers: rules?.maxMembers ?? doc.memberCount,
      officerCount: roster.officerCount,
      maxOfficers: rules?.maxOfficers ?? 0,
      seasonRank,
      members: roster.members.map(({ isMe: _isMe, ...member }) => member),
    };
  }

  /** `myRole` and `isMe` depend on the caller, so they are applied after the cache read. */
  private toViewerDetail(
    cached: CachedCrewDetail,
    viewerUserId: string,
  ): CrewDetail {
    let myRole: CrewRole | null = null;
    const members: CrewDetailMember[] = cached.members.map((member) => {
      const isMe = member.userId === viewerUserId;
      if (isMe) myRole = member.role;
      return this.toPublicMember(member, isMe);
    });

    return {
      id: cached.id,
      name: cached.name,
      tag: cached.tag,
      emblemId: cached.emblemId,
      visibility: cached.visibility,
      crewCode: cached.crewCode,
      memberCount: cached.memberCount,
      maxMembers: cached.maxMembers,
      officerCount: cached.officerCount,
      maxOfficers: cached.maxOfficers,
      seasonRank: cached.seasonRank,
      myRole,
      members,
    };
  }

  private toPublicMember(
    member: CachedCrewMember,
    isMe: boolean,
  ): CrewDetailMember {
    return {
      id: member.id,
      first_name: member.first_name,
      avatar_id: member.avatar_id,
      equipped_avatarFrame: member.equipped_avatarFrame,
      equipped_nameFrame: member.equipped_nameFrame,
      equipped_title: member.equipped_title,
      rank_text: member.rank_text,
      rank_id: member.rank_id,
      level: member.level,
      role: member.role,
      isMe,
      live_status: member.live_status,
    };
  }

  private joinState(
    memberCount: number,
    maxMembers: number,
    requested: boolean,
  ): CrewJoinState {
    if (maxMembers > 0 && memberCount >= maxMembers) {
      return CrewJoinState.FULL;
    }
    if (requested) return CrewJoinState.REQUESTED;
    return CrewJoinState.REQUEST;
  }

  private toCard(crew: MongoEntity<Crew> | Crew): CrewCard {
    const doc = crew as MongoEntity<Crew>;
    return {
      id: String(doc._id),
      name: doc.name,
      tag: doc.tag,
      emblemId: doc.emblemId,
      visibility: doc.visibility,
      crewCode: doc.crewCode,
      leaderId: String(doc.leaderId),
      memberCount: doc.memberCount,
      createdAt: doc.createdAt,
    };
  }
}
