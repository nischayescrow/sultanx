import { identityIds } from '@/modules/catalog/starter-identity';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { Types } from 'mongoose';
import { CrewRepository } from './repositories/crew.repository';
import { CreateCrewDto, CrewMemberAction, UpdateCrewDto } from './dto/crew.dto';
import {
  CachedCrewDetail,
  CachedCrewMember,
  CrewCard,
  CrewDetail,
  CrewDetailMember,
  CrewEmblemView,
  CrewEmblems,
  CrewJoinState,
  CrewNameRemoved,
  CrewSearchResult,
  CrewSeasonSummary,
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
import { RankSeasonService } from '../season/rank-season.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CrewJoinRequestService } from '../crew-join-request/crew-join-request.service';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { CrewConfigService } from '../crew-config/crew-config.service';
import { CrewConfigView } from '../crew-config/types/crew-config.type';
import { UserService } from '../user/user.service';
import { UserWithEqpInvDocType } from '../user/types/user.type';
import { SocketService } from '../socket/socket.service';
import { RemoteConfigService } from '../config/config.service';
import {
  CREW_DEFAULT_EMBLEM,
  CrewConfigKey,
  crewEmblemNumber,
} from '../config/keys/crew.schema';
import { chatWordFilter } from '../crew-chat/filter/chat-filter';
import { CrewChatService } from '../crew-chat/crew-chat.service';
import { CASE_REASON_LABELS } from '../player-report/types/player-report.types';
import type { CaseReason } from '../player-report/schemas/player-report.schema';

const SEARCH_LIMIT = 100;
const TIER_NAMES = ['I', 'II', 'III', 'IV', 'V'];
/** Default emblem Rukn (Crew System R13). */
const RUKN_EMBLEM = crewEmblemNumber(CREW_DEFAULT_EMBLEM);

/** M21 round 2: the name a crew gets when moderation removes its name. */
export function removedCrewName(crewCode: string): string {
  return `Crew ${crewCode}`;
}

/**
 * The "Crew {crew ID}" names moderation gives out (any case, after spaces are
 * collapsed). Players can't pick one: a crew holding another crew's fallback
 * name would make Remove Crew name on that crew fail (CREW_ID_NAME_TAKEN) and
 * would pass as that crew.
 */
const RESERVED_CREW_NAME = /^crew cr-\d+$/i;

export function isReservedCrewName(name: string): boolean {
  return RESERVED_CREW_NAME.test(name.trim().replace(/\s+/g, ' '));
}

@Injectable()
export class CrewService {
  private readonly logger = new Logger(CrewService.name);

  constructor(
    private readonly crewRepo: CrewRepository,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(forwardRef(() => CrewJoinRequestService))
    private readonly crewJoinRequestService: CrewJoinRequestService,
    @Inject(forwardRef(() => CrewSeasonScoreService))
    private readonly crewSeasonScoreService: CrewSeasonScoreService,
    @Inject(forwardRef(() => RankSeasonService))
    private readonly rankSeasons: RankSeasonService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewConfigService: CrewConfigService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly config: RemoteConfigService,
    @Inject(forwardRef(() => CrewChatService))
    private readonly crewChatService: CrewChatService,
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
    await this.assertNotReserved(userId, name);
    this.assertTag(tag, rules);
    await this.assertCleanWords(userId, name, tag);
    // Every Crew starts with Rukn; season emblems are earned (R13).
    if (dto.emblemId !== undefined && dto.emblemId !== RUKN_EMBLEM) {
      throw await this.localizedBadRequest(userId, 'common.CrewEmblemNotOwned');
    }

    if (await this.crewNameUnavailable(nameLower)) {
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
      emblemId: RUKN_EMBLEM,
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

    const crewIds = crews.map((crew) => String(crew._id));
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
          const doc = crew;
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

  /** Current-season place per crew (null when not listed). */
  seasonRanks(crewIds: string[]): Promise<Map<string, number | null>> {
    return this.crewSeasonScoreService.getSeasonRanks(crewIds);
  }

  /** The caller's crew snapshot (as `findById`), or `data: null` without a crew. */
  async findMine(userId: string) {
    const crewId = await this.crewMemberService.findCrewIdByUserId(userId);
    if (!crewId) return { data: null };
    return this.findById(userId, crewId);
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
    const summary = await this.crewSeasonScoreService.getCrewSeasonSummary(
      viewerUserId,
      cached.id,
    );
    const full = this.toViewerDetail(cached, viewerUserId, profiles, summary);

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
      Pick<
        Crew,
        | 'name'
        | 'nameLower'
        | 'tag'
        | 'emblemId'
        | 'visibility'
        | 'nameRemovedReason'
        | 'nameRemovedAt'
      >
    > = {};

    if (dto.name !== undefined) {
      const name = dto.name.trim().replace(/\s+/g, ' ');
      this.assertName(name, rules);
      await this.assertNotReserved(userId, name);
      await this.assertCleanWords(userId, name);
      const nameLower = name.toLowerCase();
      if (await this.crewNameUnavailable(nameLower, crewId)) {
        throw new ConflictException('Crew name is already taken');
      }
      patch.name = name;
      patch.nameLower = nameLower;
      // M21 round 2: the Leader picked a name, so the removed-name state ends
      // (the free rename after a removal is one time; renames stay free).
      patch.nameRemovedReason = null;
      patch.nameRemovedAt = null;
    }

    if (dto.tag !== undefined) {
      const tag = dto.tag.toUpperCase();
      this.assertTag(tag, rules);
      await this.assertCleanWords(userId, tag);
      if (await this.crewRepo.tagTaken(tag, crewId)) {
        throw new ConflictException('Crew tag is already taken');
      }
      patch.tag = tag;
    }

    if (dto.emblemId !== undefined) {
      const owned = await this.ownedEmblemIds(crew);
      if (!owned.has(dto.emblemId)) {
        throw await this.localizedBadRequest(
          userId,
          'common.CrewEmblemNotOwned',
        );
      }
      patch.emblemId = dto.emblemId;
    }
    if (dto.visibility !== undefined) patch.visibility = dto.visibility;

    const updated = await this.crewRepo.updateById(crewId, patch);
    if (!updated) {
      throw new NotFoundException('Crew not found');
    }

    await this.deleteCrewCache(crewId);

    // Crew System #19: members see "Crew renamed to {name}" in Crew Chat; no
    // push. Best effort: the rename stands if the line can't be written.
    if (patch.name !== undefined && patch.name !== crew.name) {
      try {
        await this.crewChatService.postRenamed(crewId, patch.name);
      } catch (error) {
        this.logger.warn(`crew ${crewId} rename line: ${String(error)}`);
      }
    }

    const lang = await this.gameSettingService.getUserLang(userId);
    return {
      message: this.localService.translateByI18(
        'common.CrewUpdatedSuccessfully',
        lang,
      ),
    };
  }

  /**
   * M21 round 2 · ADM-18b Remove Crew name (Ashish 2026-11-23 #1; the Crew
   * System rule is still to be written). The crew becomes "Crew {crew ID}"
   * and its old name is blocked for everyone, this crew included. Tag,
   * emblem and members stay. On a crew whose name was already removed it
   * changes nothing (`changed: false`). `reason` (the case reason) is kept
   * for the Leader's SOC-12r banner until a new name is picked.
   */
  async removeName(
    crewId: string,
    staffId: string,
    ref: string | null = null,
    reason: string | null = null,
  ) {
    if (!Types.ObjectId.isValid(crewId)) {
      throw new NotFoundException('Crew not found');
    }
    const crew = await this.findCrewOrThrow(crewId);
    const name = removedCrewName(crew.crewCode);
    const nameLower = name.toLowerCase();
    const result = {
      crewId,
      crewCode: crew.crewCode,
      /** The Leader gets NT-038 (Ashish 2026-11-23). */
      leaderId: crew.leaderId ? String(crew.leaderId) : null,
      oldName: crew.name,
      name,
      changed: false,
    };
    if (crew.nameLower === nameLower) return { ...result, oldName: null };
    if (await this.crewRepo.nameTaken(nameLower, crewId)) {
      throw new ConflictException('CREW_ID_NAME_TAKEN');
    }

    const blockId = await this.crewRepo.blockName({
      crewId,
      name: crew.name,
      nameLower: crew.nameLower,
      removedBy: staffId,
      ref,
    });
    try {
      const updated = await this.crewRepo.updateById(crewId, {
        name,
        nameLower,
        nameRemovedReason: reason,
        nameRemovedAt: new Date(),
      });
      if (!updated) throw new NotFoundException('Crew not found');
    } catch (error) {
      // The crew kept its name, so it must not stay blocked.
      if (blockId) {
        await this.crewRepo.unblockName(blockId).catch(() => undefined);
      }
      throw error;
    }

    await this.deleteCrewCache(crewId);
    return { ...result, changed: true };
  }

  /** Disband (SOC-14d): only the Leader as the last member (R17). */
  async remove(userId: string, crewId: string) {
    const crew = await this.requireLeader(userId, crewId);
    if (crew.memberCount > 1) {
      throw await this.localizedBadRequest(
        userId,
        'common.CrewDisbandOnlyWhenAlone',
      );
    }
    await this.disband(crewId);

    const lang = await this.gameSettingService.getUserLang(userId);
    return {
      message: this.localService.translateByI18('common.CrewDisbanded', lang),
    };
  }

  /** Removes the Crew and everything it owns (last member left). */
  async disband(crewId: string): Promise<void> {
    await this.crewMemberService.deleteByCrewId(crewId);
    await this.crewJoinRequestService.deleteByCrewId(crewId);
    await this.crewSeasonScoreService.deleteByCrewId(crewId);
    await this.crewChatService.deleteByCrewId(crewId);
    await this.crewRepo.deleteById(crewId);
    await this.deleteCrewCache(crewId);
  }

  /**
   * Grants the season Tier I..`tierReached` emblems the Crew does not own
   * yet; the newest becomes the equipped emblem (R13). A Tier whose art ID
   * is not in the `crew` config yet is still recorded.
   */
  async grantSeasonTiers(
    crewId: string,
    seasonId: number,
    tierReached: number,
  ): Promise<void> {
    const crew = await this.crewRepo.findById(crewId);
    if (!crew) return;
    const owned = new Set(
      (crew.emblems ?? [])
        .filter((e) => e.seasonId === seasonId)
        .map((e) => e.tier),
    );
    const now = new Date();
    const earned: { seasonId: number; tier: number; earnedAt: Date }[] = [];
    for (let tier = 1; tier <= Math.min(5, tierReached); tier += 1) {
      if (!owned.has(tier)) earned.push({ seasonId, tier, earnedAt: now });
    }
    if (earned.length === 0) return;

    const rules = await this.config.get('crew');
    const newest = earned[earned.length - 1].tier;
    const equip = seasonTierEmblem(rules, seasonId, newest);
    if (equip === null) {
      this.logger.warn(
        `CREW_TIER_EMBLEM_MISSING season=${seasonId} tier=${newest}: set the season's tier emblems in the crew config`,
      );
    }
    if (await this.crewRepo.addEmblems(crewId, earned, equip)) {
      await this.deleteCrewCache(crewId);
    }
  }

  /**
   * Account deletion (M12 carry-in): the player's requests, invites, chat
   * messages and membership. A Leader alone disbands the Crew; a Leader with
   * members hands the Crew to the longest-serving Officer, else the
   * longest-serving Member (pending Ashish: GDD has no rule for this case).
   */
  async purgeMember(userId: string): Promise<void> {
    await this.crewJoinRequestService.deleteByUserId(userId);
    await this.crewChatService.purgeUser(userId);

    const membership = await this.crewMemberService.findByUserId(userId);
    if (!membership) return;
    const crewId = String(membership.crewId);

    if (membership.role === CrewRole.LEADER) {
      const successor = (
        await this.crewMemberService.listRoleSlots(crewId)
      ).find((slot) => slot.userId !== userId);
      if (!successor) {
        await this.disband(crewId);
        return;
      }
      await this.crewMemberService.setRole(successor.userId, CrewRole.LEADER);
      await this.crewRepo.setLeaderId(crewId, successor.userId);
      this.logger.warn(
        `CREW_LEADER_DELETED crew=${crewId} new_leader=${successor.userId}`,
      );
    }

    await this.crewMemberService.removeMember(userId);
    await this.crewRepo.decrementMemberCount(crewId);
    await this.deleteCrewCache(crewId);
    await this.socketService.emitCrewMemberRemoved(crewId, userId);
    await this.crewSeasonScoreService.refreshQuietly(crewId);
  }

  /** Top 10 finisher stamp on that season's emblem (R15). */
  async addTopStamp(
    crewId: string,
    seasonId: number,
    place: number,
  ): Promise<void> {
    await this.crewRepo.addStamp(crewId, seasonId, place);
    await this.deleteCrewCache(crewId);
  }

  /**
   * Crew EXP (R14): final match EXP a member earned in an Auto match while
   * in the Crew. Called by match settlement; lifetime and display only.
   */
  async addMatchExp(userId: string, exp: number): Promise<void> {
    if (!Number.isFinite(exp) || exp <= 0) return;
    const crewId = await this.crewMemberService.findCrewIdByUserId(userId);
    if (!crewId) return;
    await this.crewRepo.incCrewExp(crewId, Math.floor(exp));
    await this.deleteCrewCache(crewId);
  }

  /** Emblems the caller's Crew owns and this season's Tier track (SOC-13, SOC-15). */
  async getEmblems(userId: string): Promise<{ data: CrewEmblems }> {
    const membership = await this.crewMemberService.findByUserId(userId);
    if (!membership) {
      throw await this.localizedBadRequest(userId, 'common.NotInCrew');
    }
    const crewId = String(membership.crewId);
    const [crew, rules, active] = await Promise.all([
      this.findCrewOrThrow(crewId),
      this.config.get('crew'),
      this.crewSeasonScoreService.getActiveRow(crewId),
    ]);
    const equippedId = this.equippedEmblem(crew, rules);
    const stampBySeason = new Map(
      (crew.stamps ?? []).map((st) => [st.seasonId, st.place]),
    );

    const earned: CrewEmblemView[] = [...(crew.emblems ?? [])]
      .sort((a, b) => b.seasonId - a.seasonId || b.tier - a.tier)
      .map((e) => {
        const id = seasonTierEmblem(rules, e.seasonId, e.tier);
        const theme = seasonTheme(rules, e.seasonId) ?? `Season ${e.seasonId}`;
        return {
          emblemId: id,
          code: id === null ? null : emblemCode(id),
          name: `${theme} · Tier ${TIER_NAMES[e.tier - 1]}`,
          seasonId: e.seasonId,
          tier: e.tier,
          earnedAt: toIso(e.earnedAt),
          topStampPlace: stampBySeason.get(e.seasonId) ?? null,
          equipped: id !== null && id === equippedId,
        };
      });
    const emblems: CrewEmblemView[] = [
      ...earned,
      {
        emblemId: RUKN_EMBLEM,
        code: CREW_DEFAULT_EMBLEM,
        name: 'Rukn',
        seasonId: null,
        tier: 0,
        earnedAt: toIso(crew.createdAt),
        topStampPlace: null,
        equipped: equippedId === RUKN_EMBLEM,
      },
    ];

    const row = active?.row ?? null;
    return {
      data: {
        equippedId,
        canChange: membership.role === CrewRole.LEADER,
        emblems,
        season: active
          ? {
              seasonId: active.season,
              theme: seasonTheme(rules, active.season),
              score: row?.score ?? 0,
              listed: row?.listed ?? false,
              tierReached: row?.tiersEarned ?? 0,
              tierThresholds: [...rules.tier_thresholds],
            }
          : null,
      },
    };
  }

  async findRecord(id: string) {
    return await this.crewRepo.findById(id);
  }

  /** The Captain's crew id, or null (M21 round 2: no report on your own crew). */
  async crewIdOf(userId: string): Promise<string | null> {
    return this.crewMemberService.findCrewIdByUserId(userId);
  }

  async incrementMemberCount(crewId: string) {
    const updated = await this.crewRepo.incrementMemberCount(crewId);
    await this.deleteCrewCache(crewId);
    await this.crewSeasonScoreService.refreshQuietly(crewId);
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
        const crew = await this.crewRepo.findById(crewId);
        // The last member leaving disbands the Crew (R17).
        if (crew && crew.memberCount <= 1) {
          await this.disband(crewId);
          return;
        }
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
    await this.crewSeasonScoreService.refreshQuietly(crewId);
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

  /** Taken by another crew, or removed by moderation (M21 round 2). */
  private async crewNameUnavailable(nameLower: string, exceptCrewId?: string) {
    return (
      (await this.crewRepo.nameTaken(nameLower, exceptCrewId)) ||
      (await this.crewRepo.nameBlocked(nameLower))
    );
  }

  /**
   * M21 round 2 · SOC-12q / 12r "Name available": the same checks as Create
   * crew and rename (length, word filter, taken or blocked, capitals do not
   * count). The caller's own crew name counts as free. Save checks again.
   * `taken` (M21 round 3): true only for taken or blocked, so the client
   * shows "Taken" under the field; other refusals keep the toast.
   */
  async checkName(userId: string, raw: string) {
    const name = (raw ?? '').trim().replace(/\s+/g, ' ');
    const rules = await this.activeRules();
    try {
      this.assertName(name, rules);
      await this.assertNotReserved(userId, name);
      await this.assertCleanWords(userId, name);
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      return {
        data: { available: false, taken: false, message: error.message },
      };
    }
    const myCrewId = await this.crewMemberService.findCrewIdByUserId(userId);
    if (
      await this.crewNameUnavailable(name.toLowerCase(), myCrewId ?? undefined)
    ) {
      const lang = await this.gameSettingService.getUserLang(userId);
      return {
        data: {
          available: false,
          taken: true,
          message: this.localService.translateByI18(
            'common.CrewNameTaken',
            lang,
          ),
        },
      };
    }
    return { data: { available: true, taken: false, message: null } };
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

  /** "Crew CR-12345" is moderation's fallback name (removedCrewName). */
  private async assertNotReserved(userId: string, name: string) {
    if (isReservedCrewName(name)) {
      throw await this.localizedBadRequest(userId, 'common.CrewNameReserved');
    }
  }

  private assertTag(tag: string, rules: CrewConfigView) {
    if (tag.length < rules.tagMinLength || tag.length > rules.tagMaxLength) {
      throw new BadRequestException(
        `Crew tag must be ${rules.tagMinLength}-${rules.tagMaxLength} letters or numbers`,
      );
    }
  }

  /** Crew Name and Tag are filtered (R3). */
  private async assertCleanWords(userId: string, ...texts: string[]) {
    const filter = chatWordFilter(await this.config.get('chat_filter'));
    if (texts.some((text) => filter.hasBlockedWord(text))) {
      throw await this.localizedBadRequest(userId, 'common.CrewNameNotAllowed');
    }
  }

  /** Rukn plus every earned Tier emblem whose art ID is set. */
  private async ownedEmblemIds(crew: MongoEntity<Crew>): Promise<Set<number>> {
    const rules = await this.config.get('crew');
    const ids = new Set<number>([RUKN_EMBLEM]);
    for (const e of crew.emblems ?? []) {
      const id = seasonTierEmblem(rules, e.seasonId, e.tier);
      if (id !== null) ids.add(id);
    }
    return ids;
  }

  /** Stored emblem when the Crew owns it; otherwise Rukn (pre-M11 crews). */
  private equippedEmblem(
    crew: MongoEntity<Crew>,
    rules: CrewConfigKey,
  ): number {
    if (crew.emblemId === RUKN_EMBLEM) return RUKN_EMBLEM;
    const owned = (crew.emblems ?? []).some(
      (e) => seasonTierEmblem(rules, e.seasonId, e.tier) === crew.emblemId,
    );
    return owned ? crew.emblemId : RUKN_EMBLEM;
  }

  /** The current rank season id (`season_calendar`, BF21). */
  private async activeSeasonId(): Promise<number | null> {
    return this.rankSeasons.seasonIdAt();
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
    const summary = await this.crewSeasonScoreService.getCrewSeasonSummary(
      viewerUserId,
      cached.id,
    );
    return this.toViewerDetail(cached, viewerUserId, profiles, summary);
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
      emblemId: this.equippedEmblem(doc, await this.config.get('crew')),
      visibility: doc.visibility,
      crewCode: doc.crewCode,
      memberCount: doc.memberCount,
      crewExp: doc.crewExp ?? 0,
      maxMembers: rules?.maxMembers ?? doc.memberCount,
      officerCount: slots.filter((slot) => slot.role === CrewRole.OFFICER)
        .length,
      maxOfficers: rules?.maxOfficers ?? 0,
      members: slots,
      nameRemoved: this.nameRemovedOf(doc),
    };
  }

  /** M21 round 2 · the removed-name state with the reason's English name. */
  private nameRemovedOf(doc: MongoEntity<Crew>): CrewNameRemoved | null {
    if (!doc.nameRemovedAt) return null;
    const reason = doc.nameRemovedReason ?? '';
    return {
      reason,
      reasonLabel: CASE_REASON_LABELS[reason as CaseReason] ?? reason,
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

  /**
   * `myRole`, `isMe` and the season panel depend on the caller or change with
   * every match, so they are applied after the cache read.
   */
  private toViewerDetail(
    cached: CachedCrewDetail,
    viewerUserId: string,
    profiles: Map<string, UserWithEqpInvDocType>,
    summary: CrewSeasonSummary,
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
        // user report 2026-12-03: the equipped photo / frame / name frame, as the friend cards send them
        ...identityIds(profile),
        equipped_title: profile.equipped_title,
        rank_text: profile.rank_text,
        rank_id: profile.rank_id,
        level: profile.level,
        role: slot.role,
        isMe,
        live_status: profile.live_status,
        season_rxp: summary.memberSeason.get(slot.userId)?.rxp ?? 0,
        ranked_matches: summary.memberSeason.get(slot.userId)?.matches ?? 0,
        qualified: summary.memberSeason.get(slot.userId)?.qualified ?? false,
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
      seasonRank: summary.rank,
      score: summary.score,
      gapToAbove: summary.gapToAbove,
      above: summary.above,
      contributors: summary.contributors,
      standing: summary.standing,
      crewExp: cached.crewExp ?? 0,
      myRole,
      members,
      // The reason is moderation detail: only the crew's own members see it.
      nameRemoved: myRole !== null ? (cached.nameRemoved ?? null) : null,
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

/** Art ID of a season Tier from the `crew` config; null until set. */
function seasonTierEmblem(
  rules: CrewConfigKey,
  seasonId: number,
  tier: number,
): number | null {
  const season = rules.seasons.find((x) => x.season_id === seasonId);
  const code = season?.tier_emblems[tier - 1];
  return code ? crewEmblemNumber(code) : null;
}

function seasonTheme(rules: CrewConfigKey, seasonId: number): string | null {
  return rules.seasons.find((x) => x.season_id === seasonId)?.theme ?? null;
}

function emblemCode(id: number): string {
  return `CEM-${String(id).padStart(3, '0')}`;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
