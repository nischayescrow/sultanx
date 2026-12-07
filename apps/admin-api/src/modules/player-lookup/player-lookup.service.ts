import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { CrewMemberService } from '@/modules/crew-member/crew-member.service';
import { DeleteAccReqService } from '@/modules/delete-acc-req/delete-acc-req.service';
import { InboxService } from '@/modules/inbox/inbox.service';
import { MatchPlayerDataService } from '@/modules/match-player-data/match-player-data.service';
import { MissionProgressService } from '@/modules/mission-progress/mission-progress.service';
import { PlayerInventoryService } from '@/modules/player-inventory/player-inventory.service';
import { PlayerRankStateService } from '@/modules/player-rank-state/player-rank-state.service';
import { UserAuthProviderService } from '@/modules/user-auth-provider/user-auth-provider.service';
import { UserService } from '@/modules/user/user.service';
import { WalletService } from '@/modules/wallet/wallet.service';

type Section<T> = { data: T | null; error: string | null };

/** One section of the lookup; a failing source shows its error, not a 500. */
const section = async <T>(load: () => Promise<T>): Promise<Section<T>> => {
  try {
    return { data: await load(), error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Could not load',
    };
  }
};

/**
 * Read-only support view of one player (Customer_Support, Player Profile,
 * Statistics & History): account, linked sign-ins, wallet, inventory, crew,
 * ranks, missions, Inbox, last 50 matches and deletion requests. Each part
 * comes from its own module's service.
 */
@Injectable()
export class PlayerLookupService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly authProviders: UserAuthProviderService,
    private readonly wallet: WalletService,
    private readonly inventory: PlayerInventoryService,
    private readonly crewMembers: CrewMemberService,
    private readonly rankStates: PlayerRankStateService,
    private readonly missionProgress: MissionProgressService,
    private readonly inbox: InboxService,
    private readonly matches: MatchPlayerDataService,
    @Inject(forwardRef(() => DeleteAccReqService))
    private readonly deleteRequests: DeleteAccReqService,
  ) {}

  async lookup(userId: string) {
    const id = userId.trim();
    if (!isValidObjectId(id)) throw new BadRequestException('Invalid user id!');
    const profile = await this.userService.findById(id);

    const [
      signIns,
      balances,
      inventory,
      crew,
      ranks,
      missions,
      inbox,
      recentMatches,
      deletionRequests,
    ] = await Promise.all([
      // Never return provider metaData: staff password hashes live there.
      section(async () =>
        (await this.authProviders.findByUserId(id, { metaData: 0 })).map(
          (row) => ({
            authType: row.authType,
            authId: row.authId,
            status: row.status,
            linkedAt: row.linkedAt,
          }),
        ),
      ),
      section(async () => (await this.wallet.getBalances(id)).data),
      section(() => this.inventory.findByUserId(id)),
      section(() => this.crewMembers.findByUserId(id)),
      section(() => this.rankStates.findByUserId(id)),
      section(() => this.missionProgress.findByUserId(id)),
      section(async () => (await this.inbox.findForUser(id)).data),
      section(() => this.matches.findRecentByUserId(id, 50)),
      section(async () => (await this.deleteRequests.findByUserId(id)).data),
    ]);

    return {
      data: {
        profile: profile.data,
        signIns,
        balances,
        inventory,
        crew,
        ranks,
        missions,
        inbox,
        recentMatches,
        deletionRequests,
      },
    };
  }
}
