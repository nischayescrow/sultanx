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
import { CreateCrewDto, CrewMemberAction, UpdateCrewDto } from './dto/crew.dto';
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
import { UserWithEqpInvDocType } from '../user/types/user.type';
import { SocketService } from '../socket/socket.service';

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
    @Inject(forwardRef(() => SeasonService))
    private readonly seasonService: SeasonService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewConfigService: CrewConfigService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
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
      const lang = await this.gameSettingService.getUserLang(userId);
      throw new BadRequestException(
        this.localService.translateByI18('common.CrewNameTaken', lang),
      );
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

  /** Public directory. An exact `CR-` plus 5 digits also returns a private crew. */
  async search(
    viewerUserId: string,
    q?: string,
  ): Promise<{ data: CrewSearchResult }> {
    const crewCode = this.crewCodeQuery(q);
    const [crews, rules] = await Promise.all([
      crewCode
        ? this.crewsByCode(crewCode)
        : this.crewRepo.searchPublic(q, SEARCH_LIMIT),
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
      this.userService.findFullNamesByIds(leaderIds),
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
            visibility: doc.visibility,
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

  /** Client crew snapshot. Redis holds the card and roles; profiles are filled per request. */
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

    const cached = await this.loadStableCrew(id);
    const profiles =
      !requested || requested.has('members')
        ? await this.memberProfiles(cached.members, viewerUserId)
        : new Map<string, UserWithEqpInvDocType>();
    const full = await this.withSeasonSummary(
      this.toViewerDetail(cached, viewerUserId, profiles),
      viewerUserId,
    );

    return {
      data: requested ? pickCrewFields(full, requested) : full,
    };
  }

  async update(userId: string, crewId: string, dto: UpdateCrewDto) {
    const crew = await this.findCrewOrThrow(crewId);
    const caller = await this.requireCaller(userId, crewId);
    if (this.hasMemberAction(dto)) {
      return this.applyMemberAction(userId, caller.role, crew, dto);
    }
    if (caller.role !== CrewRole.LEADER) {
      throw await this.localizedBadRequest(userId, 'common.CrewLeaderOnly');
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

  private hasMemberAction(dto: UpdateCrewDto): boolean {
    return dto.playerId !== undefined || dto.memberAction !== undefined;
  }

  private async applyMemberAction(
    callerUserId: string,
    callerRole: CrewRole,
    crew: MongoEntity<Crew>,
    dto: UpdateCrewDto,
  ) {
    const crewId = String(crew._id);
    if (
      dto.name !== undefined ||
      dto.tag !== undefined ||
      dto.emblemId !== undefined ||
      dto.visibility !== undefined
    ) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewUpdateOneChange',
      );
    }
    if (!dto.playerId || dto.memberAction === undefined) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewMemberActionRequired',
      );
    }

    const target = await this.userService.findUserByPlayerId(dto.playerId, {
      _id: 1,
    });
    if (!target) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewPlayerNotFound',
      );
    }

    const targetUserId = String(target._id);
    const membership = await this.crewMemberService.findByUserId(targetUserId);
    if (!membership || String(membership.crewId) !== crewId) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewMemberNotInCrew',
      );
    }

    if (dto.memberAction === CrewMemberAction.PROMOTE) {
      await this.promoteToOfficer(
        callerUserId,
        callerRole,
        crewId,
        targetUserId,
        membership.role,
      );
    } else if (dto.memberAction === CrewMemberAction.MAKE_LEADER) {
      await this.transferLeadership(
        callerUserId,
        callerRole,
        crewId,
        targetUserId,
        membership.role,
      );
    } else if (dto.memberAction === CrewMemberAction.DEMOTE) {
      await this.demoteToMember(
        callerUserId,
        callerRole,
        targetUserId,
        membership.role,
      );
    } else {
      await this.removeFromCrew(
        callerUserId,
        callerRole,
        crewId,
        targetUserId,
        membership.role,
      );
    }

    await this.deleteCrewCache(crewId);
    const lang = await this.gameSettingService.getUserLang(callerUserId);
    return {
      message: this.localService.translateByI18(
        'common.CrewUpdatedSuccessfully',
        lang,
      ),
    };
  }

  private async promoteToOfficer(
    callerUserId: string,
    callerRole: CrewRole,
    crewId: string,
    targetUserId: string,
    role: CrewRole,
  ) {
    if (callerRole !== CrewRole.LEADER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewLeaderOnly',
      );
    }
    if (role === CrewRole.LEADER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewCannotChangeLeader',
      );
    }
    if (role === CrewRole.OFFICER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewAlreadyOfficer',
      );
    }
    if (role !== CrewRole.MEMBER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewPromoteMemberOnly',
      );
    }

    const rules = await this.activeRules();
    const officers = await this.crewMemberService.countOfficers(crewId);
    if (officers >= rules.maxOfficers) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewOfficerLimitReached',
      );
    }

    await this.crewMemberService.setRole(targetUserId, CrewRole.OFFICER);
    await this.socketService.emitCrewMemberOnline(targetUserId);
  }

  private async demoteToMember(
    callerUserId: string,
    callerRole: CrewRole,
    targetUserId: string,
    role: CrewRole,
  ) {
    if (callerRole !== CrewRole.LEADER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewLeaderOnly',
      );
    }
    if (role === CrewRole.LEADER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewCannotChangeLeader',
      );
    }
    if (role !== CrewRole.OFFICER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewDemoteOfficerOnly',
      );
    }

    await this.crewMemberService.setRole(targetUserId, CrewRole.MEMBER);
    await this.socketService.emitCrewMemberOnline(targetUserId);
  }

  private async transferLeadership(
    callerUserId: string,
    callerRole: CrewRole,
    crewId: string,
    targetUserId: string,
    role: CrewRole,
  ) {
    if (callerRole !== CrewRole.LEADER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewLeaderOnly',
      );
    }
    if (role === CrewRole.LEADER || targetUserId === callerUserId) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewCannotChangeLeader',
      );
    }

    await this.crewMemberService.setRole(targetUserId, CrewRole.LEADER);
    await this.crewMemberService.setRole(callerUserId, CrewRole.MEMBER);
    await this.crewRepo.setLeaderId(crewId, targetUserId);
    await Promise.all([
      this.socketService.emitCrewMemberOnline(targetUserId),
      this.socketService.emitCrewMemberOnline(callerUserId),
    ]);
  }

  private async removeFromCrew(
    callerUserId: string,
    callerRole: CrewRole,
    crewId: string,
    targetUserId: string,
    role: CrewRole,
  ) {
    if (targetUserId === callerUserId) {
      if (role === CrewRole.LEADER) {
        throw await this.localizedBadRequest(
          callerUserId,
          'common.CrewLeaderMustTransferBeforeLeave',
        );
      }
    } else if (
      callerRole !== CrewRole.LEADER &&
      callerRole !== CrewRole.OFFICER
    ) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.OnlyCrewStaff',
      );
    } else if (callerRole === CrewRole.OFFICER && role !== CrewRole.MEMBER) {
      throw await this.localizedBadRequest(
        callerUserId,
        'common.CrewOfficerRemovesMembersOnly',
      );
    }

    await this.crewMemberService.removeMember(targetUserId);
    await this.crewRepo.decrementMemberCount(crewId);
    await this.socketService.emitCrewMemberRemoved(crewId, targetUserId);
  }

  private async localizedBadRequest(userId: string, key: string) {
    const lang = await this.gameSettingService.getUserLang(userId);
    return new BadRequestException(this.localService.translateByI18(key, lang));
  }

  private async findCrewOrThrow(crewId: string) {
    const crew = await this.crewRepo.findById(crewId);
    if (!crew) {
      throw new NotFoundException('Crew not found');
    }
    return crew;
  }

  private async requireCaller(userId: string, crewId: string) {
    const membership = await this.crewMemberService.findByUserId(userId);
    if (!membership || String(membership.crewId) !== crewId) {
      throw await this.localizedBadRequest(userId, 'common.NotInCrew');
    }
    return membership;
  }

  private async requireLeader(userId: string, crewId: string) {
    const crew = await this.findCrewOrThrow(crewId);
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
    await Promise.all([
      this.redisService.del(`crewData:${crewId}`),
      this.redisService.delLangKeys(`crewData:${crewId}`),
    ]);
  }

  /** Card and roles. Language-specific member fields are not part of this key. */
  private async loadStableCrew(crewId: string): Promise<CachedCrewDetail> {
    const cacheKey = `crewData:${crewId}`;
    const cachedRaw = await this.redisService.get(cacheKey);
    if (cachedRaw) {
      return JSON.parse(cachedRaw) as CachedCrewDetail;
    }

    const crew = await this.crewRepo.findById(crewId);
    if (!crew) {
      throw new NotFoundException('Crew not found');
    }

    const rules = await this.crewConfigService.getActive();
    const cached = await this.toCachedDetail(crew, rules);
    await this.redisService.set(cacheKey, cached);
    return cached;
  }

  private async toDetail(
    crew: MongoEntity<Crew> | Crew,
    viewerUserId: string,
    rules: CrewConfigView | null,
  ): Promise<CrewDetail> {
    const cached = await this.toCachedDetail(crew, rules);
    const profiles = await this.memberProfiles(cached.members, viewerUserId);
    return this.withSeasonSummary(
      this.toViewerDetail(cached, viewerUserId, profiles),
      viewerUserId,
    );
  }

  /** Season panel is viewer-specific, so it is applied after the Redis snapshot. */
  private async withSeasonSummary(
    detail: CrewDetail,
    viewerUserId: string,
  ): Promise<CrewDetail> {
    const summary = await this.crewSeasonScoreService.getCrewSeasonSummary(
      viewerUserId,
      detail.id,
    );
    return {
      ...detail,
      seasonRank: summary.rank,
      score: summary.score,
      gapToAbove: summary.gapToAbove,
      above: summary.above,
      contributors: summary.contributors,
    };
  }

  private async toCachedDetail(
    crew: MongoEntity<Crew> | Crew,
    rules: CrewConfigView | null,
  ): Promise<CachedCrewDetail> {
    const doc = crew as MongoEntity<Crew>;
    const crewId = String(doc._id);
    const slots = await this.crewMemberService.listRoleSlots(crewId);

    return {
      id: crewId,
      name: doc.name,
      tag: doc.tag,
      emblemId: doc.emblemId,
      visibility: doc.visibility,
      crewCode: doc.crewCode,
      memberCount: doc.memberCount,
      maxMembers: rules?.maxMembers ?? doc.memberCount,
      officerCount: slots.filter((slot) => slot.role === CrewRole.OFFICER)
        .length,
      maxOfficers: rules?.maxOfficers ?? 0,
      members: slots,
    };
  }

  /** Names, cosmetics, rank, level, and live status from each player's own cache. */
  private async memberProfiles(
    slots: CachedCrewMember[],
    viewerUserId: string,
  ): Promise<Map<string, UserWithEqpInvDocType>> {
    const lang = await this.gameSettingService.getUserLang(viewerUserId);
    return this.userService.getProfilesByMongoUserId(
      slots.map((slot) => slot.userId),
      lang,
    );
  }

  /** `myRole` and `isMe` depend on the caller, so they are applied after the cache read. */
  private toViewerDetail(
    cached: CachedCrewDetail,
    viewerUserId: string,
    profiles: Map<string, UserWithEqpInvDocType>,
  ): CrewDetail {
    let myRole: CrewRole | null = null;
    const members: CrewDetailMember[] = [];

    for (const slot of cached.members) {
      const isMe = slot.userId === viewerUserId;
      if (isMe) myRole = slot.role;

      const profile = profiles.get(slot.userId);
      if (!profile) continue;

      members.push({
        id: profile.id,
        first_name: profile.first_name,
        avatar_id: profile.avatar_id,
        equipped_avatarFrame: profile.equipped_avatarFrame,
        equipped_nameFrame: profile.equipped_nameFrame,
        equipped_title: profile.equipped_title,
        rank_text: profile.rank_text,
        rank_id: profile.rank_id,
        level: profile.level,
        role: slot.role,
        isMe,
        live_status: profile.live_status,
      });
    }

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
      seasonRank: 0,
      score: 0,
      gapToAbove: 0,
      above: null,
      contributors: [],
      myRole,
      members,
    };
  }

  /** `CR-` plus 5 digits. Anything else stays a public name or tag search. */
  private crewCodeQuery(q?: string): string | null {
    const text = q?.trim().toUpperCase() ?? '';
    return /^CR-\d{5}$/.test(text) ? text : null;
  }

  private async crewsByCode(crewCode: string): Promise<MongoEntity<Crew>[]> {
    const crew = await this.crewRepo.findByCrewCode(crewCode);
    return crew ? [crew] : [];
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
