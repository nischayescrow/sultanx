import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { UserService } from '../user/user.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { WalletService } from '../wallet/wallet.service';
import { RewardGrantService } from '../reward-grant/reward-grant.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { LxpBoostService } from '../lxp-boost/lxp-boost.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { MatchSettleService } from '../match-settle/match-settle.service';
import { PlaySessionService } from '../play-session/play-session.service';
import { PlateAuctionService } from '../plate-auction/plate-auction.service';
import { PlatesService } from '../plates/plates.service';
import { InboxService } from '../inbox/inbox.service';
import { BattlePassService } from '../battle-pass/battle-pass.service';
import { LiveEventsService } from '../live-events/live-events.service';

export type ExportSection = {
  section: string;
  read: (userId: string) => Promise<unknown[]>;
};

/**
 * Where the SET-14 file comes from (Legal Rule 2). Every read is the owning
 * module's own export hook: Settings registers no other module's schema.
 */
@Injectable()
export class AccountExportSources {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => UserAuthProviderService))
    private readonly providers: UserAuthProviderService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
    @Inject(forwardRef(() => RewardGrantService))
    private readonly rewardGrants: RewardGrantService,
    @Inject(forwardRef(() => RewardProgressService))
    private readonly rewardProgress: RewardProgressService,
    @Inject(forwardRef(() => LxpBoostService))
    private readonly lxpBoosts: LxpBoostService,
    @Inject(forwardRef(() => LevelProgressService))
    private readonly levelProgress: LevelProgressService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achievements: AchievementProgressService,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly matches: MatchPlayerDataService,
    @Inject(forwardRef(() => MatchSettleService))
    private readonly matchSettle: MatchSettleService,
    @Inject(forwardRef(() => PlaySessionService))
    private readonly playSessions: PlaySessionService,
    @Inject(forwardRef(() => PlateAuctionService))
    private readonly auctions: PlateAuctionService,
    @Inject(forwardRef(() => PlatesService))
    private readonly plates: PlatesService,
    @Inject(forwardRef(() => InboxService))
    private readonly inbox: InboxService,
    @Inject(forwardRef(() => BattlePassService))
    private readonly battlePass: BattlePassService,
    @Inject(forwardRef(() => LiveEventsService))
    private readonly liveEvents: LiveEventsService,
  ) {}

  account(userId: string) {
    return this.users.exportAccount(userId);
  }

  /** Sign-in method types only; provider subject ids are not exported. */
  signInMethods(userId: string) {
    return this.providers.findByUserId(userId, {
      _id: 0,
      authType: 1,
      status: 1,
    });
  }

  /** The file's sections, in file order. */
  sections(): readonly ExportSection[] {
    return [
      { section: 'settings', read: (id) => this.gameSettings.exportRows(id) },
      {
        section: 'name_history',
        read: (id) => this.users.exportNameHistory(id),
      },
      { section: 'inventory', read: (id) => this.inventory.exportRows(id) },
      { section: 'wallet_ledger', read: (id) => this.wallet.exportLedger(id) },
      {
        section: 'reward_grants',
        read: (id) => this.rewardGrants.exportRows(id),
      },
      {
        section: 'daily_reward_claims',
        read: (id) => this.rewardProgress.exportDailyClaims(id),
      },
      { section: 'lxp_boosts', read: (id) => this.lxpBoosts.exportRows(id) },
      {
        section: 'level_progress',
        read: (id) => this.levelProgress.exportRows(id),
      },
      {
        section: 'achievement_progress',
        read: (id) => this.achievements.exportRows(id),
      },
      { section: 'matches', read: (id) => this.matches.exportRows(id) },
      {
        section: 'training_bests',
        read: (id) => this.matchSettle.exportTrainingBests(id),
      },
      {
        section: 'play_sessions',
        read: (id) => this.playSessions.exportRows(id),
      },
      { section: 'plate_bids', read: (id) => this.auctions.exportBids(id) },
      {
        section: 'plate_escrows',
        read: (id) => this.auctions.exportEscrows(id),
      },
      { section: 'plates', read: (id) => this.plates.exportRows(id) },
      { section: 'inbox', read: (id) => this.inbox.exportRows(id) },
      {
        section: 'battle_pass',
        read: (id) => this.battlePass.exportRows(id),
      },
      {
        section: 'live_events',
        read: (id) => this.liveEvents.exportRows(id),
      },
    ];
  }
}
