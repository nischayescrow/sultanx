import { identityIds } from '@/modules/catalog/starter-identity';
import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { CrewMemberRepository } from './repositories/crew-member.repository';
import { CrewRole } from './schemas/crew-member.schema';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { RedisService } from '../redis/redis.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { UserWithEqpInvDocType } from '../user/types/user.type';
import { Language } from '../game-setting/schemas/game-setting.schema';

export type CrewMemberSocketRow = UserWithEqpInvDocType & {
  userId: string;
  role: CrewRole;
  online: boolean;
};

export type CrewMembersSnapshot = {
  crewId: string;
  onlineCount: number;
  memberCount: number;
  members: CrewMemberSocketRow[];
};

export type CrewRoster = {
  crewId: string;
  role: CrewRole;
  memberUserIds: string[];
};

@Injectable()
export class CrewMemberService {
  constructor(
    private readonly memberRepo: CrewMemberRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** Crew id for the player's single membership, if they have one. */
  async findCrewIdByUserId(userId: string): Promise<string | null> {
    const member = await this.memberRepo.findByUserId(userId);
    return member ? String(member.crewId) : null;
  }

  async findByUserId(userId: string) {
    return await this.memberRepo.findByUserId(userId);
  }

  /** Leader row created with the crew. One membership per player. */
  async addLeader(crewId: string, userId: string): Promise<void> {
    await this.memberRepo.create({
      crewId,
      userId,
      role: CrewRole.LEADER,
    });
  }

  async setRole(userId: string, role: CrewRole): Promise<void> {
    await this.memberRepo.setRole(userId, role);
  }

  /** Role change only while the player is in `crewId` with one of `from`; false = it changed meanwhile. */
  async changeRole(
    userId: string,
    crewId: string,
    from: CrewRole[],
    to: CrewRole,
  ): Promise<boolean> {
    return await this.memberRepo.setRoleIf(userId, crewId, from, to);
  }

  async removeMember(userId: string): Promise<void> {
    await this.memberRepo.deleteByUserId(userId);
  }

  /** Kick / leave: false when the player already left or their role changed meanwhile. */
  async removeFromCrew(
    userId: string,
    crewId: string,
    roles: CrewRole[],
  ): Promise<boolean> {
    return await this.memberRepo.deleteFromCrew(userId, crewId, roles);
  }

  async countOfficers(crewId: string): Promise<number> {
    return await this.memberRepo.countByRole(crewId, CrewRole.OFFICER);
  }

  /** Member row when a request or invite is accepted. */
  async addMember(crewId: string, userId: string): Promise<void> {
    await this.memberRepo.create({
      crewId,
      userId,
      role: CrewRole.MEMBER,
    });
  }

  async listStaffUserIds(crewId: string): Promise<string[]> {
    const members = await this.memberRepo.findByCrewId(crewId);
    return members
      .filter(
        (member) =>
          member.role === CrewRole.LEADER || member.role === CrewRole.OFFICER,
      )
      .map((member) => String(member.userId));
  }

  async findByUserIds(userIds: string[]) {
    return await this.memberRepo.findByUserIds(userIds);
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.memberRepo.deleteByCrewId(crewId);
  }

  /**
   * Roster for GET /crew/:id. Live status is the stored value, not a socket push.
   */
  async listDetailMembers(crewId: string, viewerUserId: string) {
    const members = await this.memberRepo.findByCrewId(crewId);
    const userIds = members.map((member) => String(member.userId));
    const lang = await this.gameSettingService.getUserLang(viewerUserId);
    const [profiles, identities] = await Promise.all([
      this.userService.getUsersWithEqpInventory(userIds, lang),
      this.userService.findIdentityByIds(userIds),
    ]);

    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const identityByUser = new Map(
      identities.map((identity) => [identity.userId, identity]),
    );

    let myRole: CrewRole | null = null;
    let officerCount = 0;

    const rows = members.flatMap((member) => {
      const memberUserId = String(member.userId);
      if (member.role === CrewRole.OFFICER) officerCount += 1;
      if (memberUserId === viewerUserId) myRole = member.role;

      const identity = identityByUser.get(memberUserId);
      if (!identity) return [];
      const profile = profileByPlayer.get(identity.playerId);
      if (!profile) return [];

      return [
        {
          id: profile.id,
          first_name: profile.first_name,
          avatar_id: profile.avatar_id,
          equipped_avatarFrame: profile.equipped_avatarFrame,
          equipped_nameFrame: profile.equipped_nameFrame,
          ...identityIds(profile), // user report 2026-12-03
          equipped_title: profile.equipped_title,
          rank_text: profile.rank_text,
          rank_id: profile.rank_id,
          level: profile.level,
          role: member.role,
          isMe: memberUserId === viewerUserId,
          live_status: profile.live_status,
          userId: memberUserId,
        },
      ];
    });

    return { members: rows, officerCount, myRole };
  }

  /** Crew id, role, and every member user id. Null when the player has no crew. */
  async getRoster(userId: string): Promise<CrewRoster | null> {
    const mine = await this.memberRepo.findByUserId(userId);
    if (!mine) return null;

    const crewId = String(mine.crewId);
    const members = await this.memberRepo.findByCrewId(crewId);
    return {
      crewId,
      role: mine.role,
      memberUserIds: members.map((member) => String(member.userId)),
    };
  }

  async listMemberUserIds(crewId: string): Promise<string[]> {
    const members = await this.memberRepo.findByCrewId(crewId);
    return members.map((member) => String(member.userId));
  }

  /** Membership only. Profile and live status stay on the user cache. */
  async listRoleSlots(
    crewId: string,
  ): Promise<{ userId: string; role: CrewRole }[]> {
    const members = await this.memberRepo.findByCrewId(crewId);
    return members.map((member) => ({
      userId: String(member.userId),
      role: member.role,
    }));
  }

  /**
   * Online crew members only, in the viewer's language.
   * A connected player whose stored status is offline is listed as online.
   */
  async buildSnapshot(userId: string): Promise<CrewMembersSnapshot | null> {
    const roster = await this.getRoster(userId);
    if (!roster) return null;

    const lang = await this.gameSettingService.getUserLang(userId);
    const connected = await this.redisService.getConnectedUserIds(
      roster.memberUserIds,
    );
    const connectedSet = new Set(connected);
    const onlineUserIds = roster.memberUserIds.filter((id) =>
      connectedSet.has(id),
    );
    const rows = await this.buildRows(
      onlineUserIds,
      roster,
      lang,
      connectedSet,
    );

    return {
      crewId: roster.crewId,
      onlineCount: rows.length,
      memberCount: roster.memberUserIds.length,
      members: rows,
    };
  }

  /** Full card for a connected member. Null when they are offline or have no profile. */
  async buildBoardCard(
    userId: string,
    language: Language,
  ): Promise<CrewMemberSocketRow | null> {
    const roster = await this.getRoster(userId);
    if (!roster) return null;

    const connected = await this.redisService.getConnectedUserIds([userId]);
    if (!connected.includes(userId)) return null;

    const [row] = await this.buildRows(
      [userId],
      roster,
      language,
      new Set(connected),
    );
    return row ?? null;
  }

  private async buildRows(
    userIds: string[],
    roster: CrewRoster,
    language: Language,
    connected: Set<string>,
  ): Promise<CrewMemberSocketRow[]> {
    if (userIds.length === 0) return [];

    const members = await this.memberRepo.findByCrewId(roster.crewId);
    const roleByUser = new Map(
      members.map((member) => [String(member.userId), member.role] as const),
    );

    const [profiles, identities] = await Promise.all([
      this.userService.getUsersWithEqpInventory(userIds, language),
      this.userService.findIdentityByIds(userIds),
    ]);

    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const identityByUser = new Map(
      identities.map((identity) => [identity.userId, identity]),
    );

    return userIds.flatMap((memberUserId) => {
      const identity = identityByUser.get(memberUserId);
      if (!identity) return [];
      const profile = profileByPlayer.get(identity.playerId);
      if (!profile) return [];

      const online = connected.has(memberUserId);
      const liveStatus = online
        ? profile.live_status === UserLiveStatus.OFFLINE
          ? UserLiveStatus.ONLINE
          : profile.live_status
        : UserLiveStatus.OFFLINE;

      return [
        {
          ...profile,
          live_status: liveStatus,
          userId: memberUserId,
          role: roleByUser.get(memberUserId) ?? CrewRole.MEMBER,
          online,
        },
      ];
    });
  }
}
