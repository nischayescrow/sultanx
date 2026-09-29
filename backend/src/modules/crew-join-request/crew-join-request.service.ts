import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';
import {
  CrewJoinKind,
  CrewJoinStatus,
} from './schemas/crew-join-request.schema';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewService } from '../crew/crew.service';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class CrewJoinRequestService {
  constructor(
    private readonly requestRepo: CrewJoinRequestRepository,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(forwardRef(() => CrewService))
    private readonly crewService: CrewService,
    private readonly userService: UserService,
    private readonly gameSettingService: GameSettingService,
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
    if (
      !membership ||
      (membership.role !== CrewRole.LEADER &&
        membership.role !== CrewRole.OFFICER)
    ) {
      return { data: [] };
    }

    const requests = await this.requestRepo.findPendingByCrew(
      String(membership.crewId),
      CrewJoinKind.REQUEST,
    );

    const userIds = requests.map((request) => String(request.userId));
    const lang = await this.gameSettingService.getUserLang(userId);
    const profiles = await this.userService.getUsersWithEqpInventory(
      userIds,
      lang,
    );
    const identities = await this.userService.findIdentityByIds(userIds);
    const profileByPlayer = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const playerByUser = new Map(
      identities.map((identity) => [identity.userId, identity.playerId]),
    );

    return {
      data: requests.flatMap((request) => {
        const playerId = playerByUser.get(String(request.userId));
        const player = playerId ? profileByPlayer.get(playerId) : undefined;
        if (!player) return [];
        return [
          {
            id: String(request._id),
            status: CrewJoinStatus.PENDING,
            createdAt: request.createdAt,
            player,
          },
        ];
      }),
    };
  }

  /** Pending crew invites addressed to the caller. */
  async listInvitesReceived(userId: string) {
    const invites = await this.requestRepo.findPendingForUser(
      userId,
      CrewJoinKind.INVITE,
    );

    const cards = await this.crewService.findCardsByIds(
      invites.map((invite) => String(invite.crewId)),
    );
    const cardById = new Map(cards.map((card) => [card.id, card]));

    return {
      data: invites.flatMap((invite) => {
        const crew = cardById.get(String(invite.crewId));
        if (!crew) return [];
        return [
          {
            id: String(invite._id),
            status: CrewJoinStatus.PENDING,
            createdAt: invite.createdAt,
            crew,
          },
        ];
      }),
    };
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.requestRepo.deleteByCrewId(crewId);
  }
}
