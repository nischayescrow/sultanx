import { identityIds } from '@/modules/catalog/starter-identity';
import {
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { Socket } from 'socket.io';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';
import {
  CrewJoinKind,
  CrewJoinRequest,
  CrewJoinStatus,
} from './schemas/crew-join-request.schema';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewService, crewCodeSeenKey } from '../crew/crew.service';
import { CrewVisibility } from '../crew/schemas/crew.schema';
import { PlayerBlockService } from '../player-block/player-block.service';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CrewConfigService } from '../crew-config/crew-config.service';
import { DEFAULT_CREW_CONFIG } from '../crew-config/defaults/default-crew-config';
import { riyadhStartOfDay } from '../clock/clock.util';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { trackCrewSocial } from '../crew/crew-analytics';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { SocketService } from '../socket/socket.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { CrewCard } from '../crew/types/crew.type';
import { MongoEntity } from '@/types/common.type';
import { NotifTriggerService } from '../notif/notif-trigger.service';

export type CrewSocketResult = { ok: boolean; status: number };

export enum CrewInviteTargetState {
  INVITE = 0,
  INVITED = 1,
  IN_CREW = 2,
}

@Injectable()
export class CrewJoinRequestService {
  constructor(
    private readonly requestRepo: CrewJoinRequestRepository,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(forwardRef(() => CrewService))
    private readonly crewService: CrewService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewConfigService: CrewConfigService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recentPlayerService: RecentPlayerService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    // BF25 · NT-025: the push for a Captain who is offline.
    @Optional()
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif?: NotifTriggerService,
    // Chat System #16: a block works both ways, crew invites included.
    @Optional()
    private readonly blocks?: PlayerBlockService,
    // EV-025 crew_join, sent by the server (Ashish 2026-12-03 Crew #6).
    @Optional()
    @Inject(forwardRef(() => ServerAnalyticsService))
    private readonly analytics?: ServerAnalyticsService,
  ) {}

  /** Crew ids the player has already asked to join and that are still pending. */
  async pendingRequestCrewIds(userId: string): Promise<Set<string>> {
    const requests = await this.requestRepo.findPendingForUser(
      userId,
      CrewJoinKind.REQUEST,
    );
    return new Set(requests.map((request) => String(request.crewId)));
  }

  /** Pending join requests for the caller's crew. Leader and Officer only. */
  async listJoinRequests(userId: string) {
    const membership = await this.crewMemberService.findByUserId(userId);
    if (!membership || !this.isStaff(membership.role)) {
      throw await this.staffOnly(userId);
    }

    const crewId = String(membership.crewId);
    const [requests, crew, rules] = await Promise.all([
      this.requestRepo.findPendingByCrew(crewId, CrewJoinKind.REQUEST),
      this.crewService.findRecord(crewId),
      this.crewConfigService.getActive(),
    ]);

    const userIds = requests.map((request) => String(request.userId));
    const lang = await this.gameSettingService.getUserLang(userId);
    const [profiles, identities] = await Promise.all([
      this.userService.getUsersWithEqpInventory(userIds, lang),
      this.userService.findIdentityByIds(userIds),
    ]);
    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const playerByUser = new Map(
      identities.map((identity) => [identity.userId, identity.playerId]),
    );

    const memberCount = crew?.memberCount ?? 0;
    const maxMembers = rules?.maxMembers ?? 0;

    return {
      data: {
        memberCount,
        maxMembers,
        spotsLeft: Math.max(0, maxMembers - memberCount),
        requests: requests.flatMap((request) => {
          const playerId = playerByUser.get(String(request.userId));
          const player = playerId ? profileByPlayer.get(playerId) : undefined;
          if (!player) return [];
          return [
            {
              id: String(request._id),
              status: CrewJoinStatus.PENDING,
              createdAt: request.createdAt,
              playerId: player.id,
              first_name: player.first_name,
              avatar_id: player.avatar_id,
              equipped_avatarFrame: player.equipped_avatarFrame,
              equipped_nameFrame: player.equipped_nameFrame,
              ...identityIds(player), // user report 2026-12-03
              rank_text: player.rank_text,
              rank_id: player.rank_id,
              level: player.level,
            },
          ];
        }),
      },
    };
  }

  /** Pending crew invites addressed to the caller. */
  async listInvitesReceived(userId: string) {
    const invites = await this.requestRepo.findPendingForUser(
      userId,
      CrewJoinKind.INVITE,
    );
    if (invites.length === 0) return { data: [] };

    const [cards, rules] = await Promise.all([
      this.crewService.findCardsByIds(
        invites.map((invite) => String(invite.crewId)),
      ),
      this.crewConfigService.getActive(),
    ]);
    const cardById = new Map(cards.map((card) => [card.id, card]));
    const inviterIds = invites.flatMap((invite) =>
      invite.invitedBy ? [String(invite.invitedBy)] : [],
    );
    const [names, seasonRanks] = await Promise.all([
      this.userService.findFullNamesByIds([
        ...new Set([...cards.map((card) => card.leaderId), ...inviterIds]),
      ]),
      this.crewService.seasonRanks(cards.map((card) => card.id)),
    ]);
    const maxMembers = rules?.maxMembers ?? 0;

    return {
      data: invites.flatMap((invite) => {
        const crew = cardById.get(String(invite.crewId));
        if (!crew) return [];
        const { status: _status, ...fields } = this.receivedInviteFields(
          crew,
          names.get(crew.leaderId) ?? '',
          invite.invitedBy ? (names.get(String(invite.invitedBy)) ?? '') : '',
          seasonRanks.get(crew.id) ?? null,
          maxMembers,
          invite.createdAt,
        );
        return [
          {
            id: String(invite._id),
            ...fields,
          },
        ];
      }),
    };
  }

  /** Friends or recent players with INVITE / INVITED / IN A CREW for this crew. */
  async listInviteTargets(userId: string, tab: 'friends' | 'recent') {
    const membership = await this.crewMemberService.findByUserId(userId);
    if (!membership || !this.isStaff(membership.role)) return { data: [] };

    const crewId = String(membership.crewId);
    const targetIds = await this.targetUserIds(userId, tab);
    if (targetIds.length === 0) return { data: [] };

    const lang = await this.gameSettingService.getUserLang(userId);
    const [profiles, identities, memberships, pendingInvites] =
      await Promise.all([
        this.userService.getUsersWithEqpInventory(targetIds, lang),
        this.userService.findIdentityByIds(targetIds),
        this.crewMemberService.findByUserIds(targetIds),
        this.requestRepo.findPendingInvitesForUsers(crewId, targetIds),
      ]);

    const cards = await this.crewService.findCardsByIds(
      memberships.map((row) => String(row.crewId)),
    );
    const tagByCrew = new Map(cards.map((card) => [card.id, card.tag]));
    const emblemByCrew = new Map(cards.map((card) => [card.id, card.emblemId]));
    const crewByUser = new Map(
      memberships.map((row) => [String(row.userId), String(row.crewId)]),
    );
    const invited = new Set(pendingInvites.map((row) => String(row.userId)));
    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const playerByUser = new Map(
      identities.map((identity) => [identity.userId, identity.playerId]),
    );

    return {
      data: targetIds.flatMap((targetId) => {
        const playerId = playerByUser.get(targetId);
        const player = playerId ? profileByPlayer.get(playerId) : undefined;
        if (!player) return [];
        const theirCrew = crewByUser.get(targetId);
        const inThisCrew = theirCrew === crewId;
        return [
          {
            playerId: player.id,
            first_name: player.first_name,
            last_name: player.last_name,
            equipped_avatarFrame: player.equipped_avatarFrame,
            equipped_nameFrame: player.equipped_nameFrame,
            ...identityIds(player), // user report 2026-12-03
            equipped_title: player.equipped_title,
            rank_text: player.rank_text,
            rank_id: player.rank_id,
            level: player.level,
            avatar_id: player.avatar_id,
            live_status: player.live_status,
            crewTag: theirCrew ? (tagByCrew.get(theirCrew) ?? '') : '',
            // The emblem beside the tag (Ashish 2026-12-03 Crew #7).
            crewEmblemId: theirCrew
              ? (emblemByCrew.get(theirCrew) ?? null)
              : null,
            inviteState: inThisCrew
              ? CrewInviteTargetState.IN_CREW
              : invited.has(targetId)
                ? CrewInviteTargetState.INVITED
                : CrewInviteTargetState.INVITE,
          },
        ];
      }),
    };
  }

  async sendJoinRequest(
    client: Socket,
    crewId: string,
  ): Promise<CrewSocketResult> {
    const userId = this.userId(client);
    if (!userId) return this.fail(client, 401, 'common.Unauthorized');

    const existingCrew =
      await this.crewMemberService.findCrewIdByUserId(userId);
    if (existingCrew) return this.fail(client, 400, 'common.AlreadyInCrew');

    const crew = await this.crewService.findRecord(crewId);
    if (!crew) return this.fail(client, 404, 'common.CrewNotFound');
    if (crew.visibility === CrewVisibility.PRIVATE) {
      // Crew #7 (R7): a Private crew's Crew ID joins directly, with no
      // request; sharing the ID is the Leader's consent. The Captain searched
      // that exact ID (the directory's "Join with Crew ID").
      if (await this.redisService.exists(crewCodeSeenKey(userId, crewId))) {
        return this.joinByCrewId(client, userId, crewId, crew.name);
      }
      // A Private crew takes no join requests (SOC-15b): invite or Crew ID only.
      return this.fail(client, 403, 'common.CrewIsPrivate');
    }
    // Crew #6 (Ashish 2026-12-03 round 2 #13): a Public crew always uses the
    // request flow, also when it was found by its exact Crew ID.
    if (await this.isFull(crew.memberCount)) {
      return this.fail(client, 400, 'common.CrewIsFull');
    }

    const duplicate = await this.requestRepo.findPendingBetween(
      crewId,
      userId,
      CrewJoinKind.REQUEST,
    );
    if (duplicate) {
      return this.fail(client, 400, 'common.CrewJoinAlreadyRequested');
    }

    // Crew #5: at most `maxOpenJoinRequests` (5) open requests per Captain.
    const [rules, open] = await Promise.all([
      this.crewConfigService.getActive(),
      this.requestRepo.findPendingForUser(userId, CrewJoinKind.REQUEST),
    ]);
    const maxOpen =
      rules?.maxOpenJoinRequests ?? DEFAULT_CREW_CONFIG.maxOpenJoinRequests;
    if (open.length >= maxOpen) {
      return this.fail(client, 400, 'common.CrewJoinRequestLimit', {
        max: maxOpen,
      });
    }

    let created: { _id: unknown; createdAt?: Date };
    try {
      created = await this.requestRepo.create({
        crewId,
        userId,
        kind: CrewJoinKind.REQUEST,
      });
    } catch (error) {
      if (this.isDuplicate(error)) {
        return this.fail(client, 400, 'common.CrewJoinAlreadyRequested');
      }
      throw error;
    }

    await this.notifyStaffOfRequest(
      crewId,
      userId,
      String(created._id),
      created.createdAt,
    );
    await this.toast(client, 200, 'common.CrewJoinRequestSent');
    return { ok: true, status: 200 };
  }

  async respondJoinRequest(
    client: Socket,
    requestId: string,
    accept: boolean,
  ): Promise<CrewSocketResult> {
    const userId = this.userId(client);
    if (!userId) return this.fail(client, 401, 'common.Unauthorized');

    const request = await this.requestRepo.findById(requestId);
    if (
      !request ||
      request.status !== CrewJoinStatus.PENDING ||
      request.kind !== CrewJoinKind.REQUEST
    ) {
      return this.fail(client, 404, 'common.CrewJoinRequestNotFound');
    }

    const crewId = String(request.crewId);
    const requesterId = String(request.userId);
    const membership = await this.crewMemberService.findByUserId(userId);
    if (
      !membership ||
      !this.isStaff(membership.role) ||
      String(membership.crewId) !== crewId
    ) {
      return this.fail(client, 403, 'common.OnlyCrewStaff');
    }

    if (!accept) {
      await this.requestRepo.setStatus(requestId, CrewJoinStatus.REJECTED);
      await this.crewService.clearDetailCache(crewId);
      this.socketService.emitToUser(requesterId, 'crew:join:resolved', {
        crewId,
        requestId,
        status: CrewJoinStatus.REJECTED,
      });
      await this.notifyStaffRequestRemoved(crewId, requestId, userId);
      return { ok: true, status: 200 };
    }

    const joined = await this.acceptIntoCrew(crewId, requesterId, requestId);
    if (joined === 'full') return this.fail(client, 400, 'common.CrewIsFull');
    if (joined === 'in-crew') {
      await this.requestRepo.setStatus(requestId, CrewJoinStatus.CANCELLED);
      await this.notifyStaffRequestRemoved(crewId, requestId, userId);
      return this.fail(client, 400, 'common.PlayerAlreadyInCrew');
    }

    this.socketService.emitToUser(requesterId, 'crew:join:resolved', {
      crewId,
      requestId,
      status: CrewJoinStatus.ACCEPTED,
    });
    await this.notifyStaffRequestRemoved(crewId, requestId, userId);
    return { ok: true, status: 200 };
  }

  async sendInvite(
    client: Socket,
    playerId: string,
  ): Promise<CrewSocketResult> {
    const userId = this.userId(client);
    if (!userId) return this.fail(client, 401, 'common.Unauthorized');

    const membership = await this.crewMemberService.findByUserId(userId);
    if (!membership || !this.isStaff(membership.role)) {
      return this.fail(client, 403, 'common.OnlyCrewStaff');
    }

    const crewId = String(membership.crewId);
    const target = await this.userService.findUserByPlayerId(playerId, {
      _id: 1,
    });
    if (!target) return this.fail(client, 404, 'common.ReceiverNotFound');

    const targetId = String(target._id);
    if (targetId === userId) {
      return this.fail(client, 400, 'common.CannotInviteSelf');
    }

    const allowed = await this.canInvite(userId, targetId);
    if (!allowed) return this.fail(client, 400, 'common.CrewInviteNotAllowed');
    if (await this.blockedEitherWay(userId, targetId)) {
      return this.fail(client, 403, 'common.CrewInviteBlocked');
    }

    const targetCrew =
      await this.crewMemberService.findCrewIdByUserId(targetId);
    if (targetCrew === crewId) {
      return this.fail(client, 400, 'common.PlayerAlreadyInCrew');
    }

    const crew = await this.crewService.findRecord(crewId);
    if (!crew) return this.fail(client, 404, 'common.CrewNotFound');
    if (await this.isFull(crew.memberCount)) {
      return this.fail(client, 400, 'common.CrewIsFull');
    }

    const duplicate = await this.requestRepo.findPendingBetween(
      crewId,
      targetId,
      CrewJoinKind.INVITE,
    );
    if (duplicate)
      return this.fail(client, 400, 'common.CrewInviteAlreadySent');

    // Crew #5: at most `maxInvitesPerCrewPerDay` (30) invites per crew per
    // Riyadh day, whoever sent them and whatever became of them.
    const rules = await this.crewConfigService.getActive();
    const maxPerDay =
      rules?.maxInvitesPerCrewPerDay ??
      DEFAULT_CREW_CONFIG.maxInvitesPerCrewPerDay;
    const sentToday = await this.requestRepo.countInvitesSentSince(
      crewId,
      riyadhStartOfDay(new Date()),
    );
    if (sentToday >= maxPerDay) {
      return this.fail(client, 400, 'common.CrewInviteDailyLimit', {
        max: maxPerDay,
      });
    }

    let created: { _id: unknown; createdAt?: Date };
    try {
      created = await this.requestRepo.create({
        crewId,
        userId: targetId,
        kind: CrewJoinKind.INVITE,
        invitedBy: userId,
      });
    } catch (error) {
      if (this.isDuplicate(error)) {
        return this.fail(client, 400, 'common.CrewInviteAlreadySent');
      }
      throw error;
    }

    await this.notifyInviteReceived(
      targetId,
      crewId,
      String(created._id),
      created.createdAt,
      crew.name,
      userId,
    );
    await this.toast(client, 200, 'common.CrewInviteSent');
    return { ok: true, status: 200 };
  }

  async respondInvite(
    client: Socket,
    requestId: string,
    accept: boolean,
  ): Promise<CrewSocketResult> {
    const userId = this.userId(client);
    if (!userId) return this.fail(client, 401, 'common.Unauthorized');

    const request = await this.requestRepo.findById(requestId);
    if (
      !request ||
      request.status !== CrewJoinStatus.PENDING ||
      request.kind !== CrewJoinKind.INVITE ||
      String(request.userId) !== userId
    ) {
      return this.fail(client, 404, 'common.CrewInviteNotFound');
    }

    const crewId = String(request.crewId);
    const invitedBy = request.invitedBy ? String(request.invitedBy) : null;

    if (!accept) {
      await this.requestRepo.setStatus(requestId, CrewJoinStatus.REJECTED);
      if (invitedBy) {
        this.socketService.emitToUser(invitedBy, 'crew:invite:resolved', {
          requestId,
          crewId,
          status: CrewJoinStatus.REJECTED,
        });
      }
      return { ok: true, status: 200 };
    }

    const joined = await this.acceptIntoCrew(crewId, userId, requestId);
    if (joined === 'full') return this.fail(client, 400, 'common.CrewIsFull');
    if (joined === 'in-crew') {
      return this.fail(client, 400, 'common.LeaveCrewBeforeAcceptingInvite');
    }

    if (invitedBy) {
      this.socketService.emitToUser(invitedBy, 'crew:invite:resolved', {
        requestId,
        crewId,
        status: CrewJoinStatus.ACCEPTED,
      });
    }
    return { ok: true, status: 200 };
  }

  /**
   * Ashish 2026-12-03 Crew #4: a crew switched to Private takes no join
   * requests, so its pending ones are cancelled. The requester gets no notice
   * (the request simply disappears); online staff see it leave their list.
   */
  async cancelRequestsForPrivate(crewId: string): Promise<number> {
    const rows = await this.requestRepo.cancelPendingRequestsOfCrew(crewId);
    await Promise.all(
      rows.map((row) =>
        this.notifyStaffRequestRemoved(crewId, String(row._id)),
      ),
    );
    return rows.length;
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.requestRepo.deleteByCrewId(crewId);
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.requestRepo.deleteByUserId(userId);
  }

  /**
   * Crew #7: the Captain searched this Private crew's exact Crew ID, so the
   * join goes through at once (no request). Blocked only when the crew is full (R1) or
   * the Captain is in a crew (R4). The client gets `crew:join:resolved`
   * accepted, as for an accepted request.
   */
  private async joinByCrewId(
    client: Socket,
    userId: string,
    crewId: string,
    crewName: string,
  ): Promise<CrewSocketResult> {
    const joined = await this.acceptIntoCrew(crewId, userId, null);
    if (joined === 'full') return this.fail(client, 400, 'common.CrewIsFull');
    if (joined === 'in-crew') {
      return this.fail(client, 400, 'common.AlreadyInCrew');
    }
    await this.redisService.del(crewCodeSeenKey(userId, crewId));
    this.socketService.emitToUser(userId, 'crew:join:resolved', {
      crewId,
      requestId: null,
      status: CrewJoinStatus.ACCEPTED,
    });
    await this.toast(client, 200, 'common.CrewJoinedByCrewId', {
      name: crewName,
    });
    return { ok: true, status: 200 };
  }

  private async acceptIntoCrew(
    crewId: string,
    userId: string,
    requestId: string | null,
  ): Promise<'ok' | 'full' | 'in-crew'> {
    const existing = await this.crewMemberService.findCrewIdByUserId(userId);
    if (existing) return 'in-crew';

    const crew = await this.crewService.findRecord(crewId);
    if (!crew) return 'in-crew';

    // R1 (30 members): the slot is taken in one write before the member row,
    // so two accepts at 29 / 30 can't both get in; it is given back if the
    // row can't be added.
    const rules = await this.crewConfigService.getActive();
    const reserved = await this.crewService.reserveMemberSlot(
      crewId,
      rules?.maxMembers ?? 0,
    );
    if (!reserved) return 'full';

    try {
      await this.crewMemberService.addMember(crewId, userId);
    } catch (error) {
      await this.crewService.releaseMemberSlot(crewId);
      if (this.isDuplicate(error)) return 'in-crew';
      throw error;
    }

    await this.crewService.memberAdded(crewId);
    if (requestId) {
      await this.requestRepo.setStatus(requestId, CrewJoinStatus.ACCEPTED);
    }
    // R8: invites never expire (the player may leave and accept one later);
    // only their other join requests end.
    const cancelled = await this.requestRepo.cancelOtherRequests(
      userId,
      requestId,
    );
    await this.notifyCancelled(cancelled);
    await this.socketService.emitCrewMemberJoined(userId);
    trackCrewSocial(this.analytics, userId, 'crew_join', crewId);
    return 'ok';
  }

  private async notifyStaffOfRequest(
    crewId: string,
    requesterId: string,
    requestId: string,
    createdAt?: Date,
  ) {
    const online = await this.onlineStaff(crewId);
    if (online.length === 0) return;

    const groups = await this.groupByLanguage(online);
    await Promise.all(
      [...groups.entries()].map(async ([language, recipientIds]) => {
        const [player] = await this.userService.getUsersWithEqpInventory(
          [requesterId],
          language,
        );
        if (!player) return;
        const message = this.localService.translateByI18(
          'common.CrewJoinRequestReceived',
          language,
          { name: player.first_name },
        );
        for (const recipientId of recipientIds) {
          this.socketService.emitToUser(recipientId, 'crew:join:requested', {
            requestId,
            createdAt,
            playerId: player.id,
            firstName: player.first_name,
            last_name: player.last_name,
            equipped_avatarFrame: player.equipped_avatarFrame,
            equipped_nameFrame: player.equipped_nameFrame,
            ...identityIds(player), // user report 2026-12-03
            equipped_title: player.equipped_title,
            rank_text: player.rank_text,
            rank_id: player.rank_id,
            level: player.level,
            picture: player.picture,
            avatar_id: player.avatar_id,
            live_status: player.live_status,
          });
          this.socketService.emitToUser(recipientId, 'message', {
            status: 200,
            message,
          });
        }
      }),
    );
  }

  private async notifyInviteReceived(
    targetId: string,
    crewId: string,
    requestId: string,
    createdAt: Date | undefined,
    crewName: string,
    invitedBy: string,
  ) {
    const connected = await this.redisService.getConnectedUserIds([targetId]);
    if (!connected.includes(targetId)) {
      await this.pushInviteOffline(targetId, requestId, crewName, invitedBy);
      return;
    }

    const [[crew], rules, seasonRanks] = await Promise.all([
      this.crewService.findCardsByIds([crewId]),
      this.crewConfigService.getActive(),
      this.crewService.seasonRanks([crewId]),
    ]);
    if (!crew) return;

    const names = await this.userService.findFullNamesByIds([
      ...new Set([crew.leaderId, invitedBy]),
    ]);
    const lang = await this.gameSettingService.getUserLang(targetId);
    const message = this.localService.translateByI18(
      'common.CrewInviteReceived',
      lang,
      { name: crewName },
    );
    this.socketService.emitToUser(targetId, 'crew:invite:received', {
      invitationId: requestId,
      ...this.receivedInviteFields(
        crew,
        names.get(crew.leaderId) ?? '',
        names.get(invitedBy) ?? '',
        seasonRanks.get(crewId) ?? null,
        rules?.maxMembers ?? 0,
        createdAt,
      ),
    });
    this.socketService.emitToUser(targetId, 'message', {
      status: 200,
      message,
    });
  }

  /**
   * BF25 · NT-025 'You're invited': an offline Captain gets the push (an
   * online one sees the socket card). Never throws into the invite.
   */
  private async pushInviteOffline(
    targetId: string,
    requestId: string,
    crewName: string,
    invitedBy: string,
  ): Promise<void> {
    if (!this.notif) return;
    try {
      const names = await this.userService.findFullNamesByIds([invitedBy]);
      const name = names.get(invitedBy);
      if (!name) return;
      await this.notif.socialInvite({
        userId: targetId,
        inviteId: requestId,
        name,
        kind: 'crew',
        crewName,
      });
    } catch {
      // best-effort push
    }
  }

  /** SOC-12o / 14a / 14e: "{invitedByName} invited you · Season rank #n". */
  private receivedInviteFields(
    crew: CrewCard,
    leaderName: string,
    invitedByName: string,
    seasonRank: number | null,
    maxMembers: number,
    createdAt?: Date,
  ) {
    return {
      status: CrewJoinStatus.PENDING,
      inviteCreatedAt: createdAt,
      crewId: crew.id,
      crewCode: crew.crewCode,
      crewName: crew.name,
      emblemId: crew.emblemId,
      tag: crew.tag,
      leaderName,
      invitedByName,
      seasonRank,
      visibility: crew.visibility,
      memberCount: crew.memberCount,
      maxMembers,
    };
  }

  private async notifyStaffRequestRemoved(
    crewId: string,
    requestId: string,
    exceptUserId?: string,
  ) {
    const online = await this.onlineStaff(crewId, exceptUserId);
    for (const recipientId of online) {
      this.socketService.emitToUser(recipientId, 'crew:join:removed', {
        crewId,
        requestId,
      });
    }
  }

  private async notifyCancelled(rows: MongoEntity<CrewJoinRequest>[]) {
    await Promise.all(
      rows.map(async (row) => {
        const crewId = String(row.crewId);
        const requestId = String(row._id);
        if (row.kind === CrewJoinKind.REQUEST) {
          await this.notifyStaffRequestRemoved(crewId, requestId);
          return;
        }
        if (row.invitedBy) {
          this.socketService.emitToUser(
            String(row.invitedBy),
            'crew:invite:resolved',
            {
              requestId,
              crewId,
              status: CrewJoinStatus.CANCELLED,
            },
          );
        }
      }),
    );
  }

  private async onlineStaff(crewId: string, exceptUserId?: string) {
    const staff = (
      await this.crewMemberService.listStaffUserIds(crewId)
    ).filter((id) => id !== exceptUserId);
    if (staff.length === 0) return [];
    const connected = await this.redisService.getConnectedUserIds(staff);
    const online = new Set(connected);
    return staff.filter((id) => online.has(id));
  }

  private async blockedEitherWay(a: string, b: string): Promise<boolean> {
    if (!this.blocks) return false;
    const [aBlockedB, bBlockedA] = await Promise.all([
      this.blocks.hasBlocked(a, b),
      this.blocks.hasBlocked(b, a),
    ]);
    return aBlockedB || bBlockedA;
  }

  private async canInvite(senderId: string, receiverId: string) {
    const friendIds = await this.friendReqService.getAllFriendIds(senderId);
    if (friendIds.some((id) => String(id) === receiverId)) return true;
    const recent = await this.recentPlayerService.findByRecentPlayerId(
      senderId,
      receiverId,
      { _id: 1 },
    );
    return !!recent;
  }

  private async targetUserIds(userId: string, tab: 'friends' | 'recent') {
    if (tab === 'friends') {
      const ids = await this.friendReqService.getAllFriendIds(userId);
      return [...new Set(ids.map(String))].filter((id) => id !== userId);
    }

    const rows = await this.recentPlayerService.getCurrRecentPlayers(userId);
    const ids = rows.map((row) =>
      String(row.userId) === userId
        ? String(row.recentPlayerId)
        : String(row.userId),
    );
    return [...new Set(ids)].filter((id) => id !== userId);
  }

  private async isFull(memberCount: number) {
    const rules = await this.crewConfigService.getActive();
    const maxMembers = rules?.maxMembers ?? 0;
    return maxMembers > 0 && memberCount >= maxMembers;
  }

  private async staffOnly(userId: string) {
    const lang = await this.gameSettingService.getUserLang(userId);
    return new ForbiddenException(
      this.localService.translateByI18('common.OnlyCrewStaff', lang),
    );
  }

  private isStaff(role: CrewRole | undefined) {
    return role === CrewRole.LEADER || role === CrewRole.OFFICER;
  }

  private userId(client: Socket): string | null {
    return client.data?.user ? String(client.data.user) : null;
  }

  private async fail(
    client: Socket,
    status: number,
    key: string,
    args?: Record<string, string | number>,
  ): Promise<CrewSocketResult> {
    await this.toast(client, status, key, args);
    return { ok: false, status };
  }

  private async toast(
    client: Socket,
    status: number,
    key: string,
    args?: Record<string, string | number>,
  ) {
    const userId = this.userId(client) ?? undefined;
    const lang = userId
      ? await this.gameSettingService.getUserLang(userId)
      : Language.ENGLISH;
    client.emit('message', {
      status,
      message: args
        ? this.localService.translateByI18(key, lang, args)
        : this.localService.translateByI18(key, lang),
    });
  }

  private async groupByLanguage(userIds: string[]) {
    const languageByUser = await this.gameSettingService.getUsersLang(userIds);
    const groups = new Map<Language, string[]>();
    for (const id of userIds) {
      const language = languageByUser.get(id) ?? Language.ENGLISH;
      const group = groups.get(language) ?? [];
      group.push(id);
      groups.set(language, group);
    }
    return groups;
  }

  private isDuplicate(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: number }).code === 11000
    );
  }
}
