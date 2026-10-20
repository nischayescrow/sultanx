import { Test, TestingModule } from '@nestjs/testing';
import { UserService } from './user.service';
import { UserRepository } from './repositories/user.repository';
import { UserNameHistoryRepository } from './repositories/user-name-history.repository';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RewardProgressService } from '../daily-reward/reward-progress.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { LevelProgressService } from '../level-progress/level-progress.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { DeleteAccReqService } from '../delete-acc-req/delete-acc-req.service';
import { FeedbackService } from '../feedback/feedback.service';
import { GameOpenService } from '../game-open/game-open.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { PlayerRankStateService } from '../player-rank-state/player-rank-state.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AssetDataService } from '../assetData/assetData.service';
import { CarConfigService } from '../car-config/car-config.service';
import { SocketService } from '../socket/socket.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { AuthService } from '../auth/auth.service';
import { MissionBoardService } from '../mission/mission-board.service';
import { MissionProgressService } from '../mission-progress/mission-progress.service';
import { InboxService } from '../inbox/inbox.service';

describe('UserService', () => {
  let service: UserService;

  const stub = {};

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: UserRepository, useValue: stub },
        { provide: UserNameHistoryRepository, useValue: stub },
        { provide: GameSettingService, useValue: stub },
        { provide: LeaderboardService, useValue: stub },
        { provide: FriendReqService, useValue: stub },
        { provide: RewardProgressService, useValue: stub },
        { provide: AchievementProgressService, useValue: stub },
        { provide: LevelProgressService, useValue: stub },
        { provide: PlayerlevelService, useValue: stub },
        { provide: PlayerInventoryService, useValue: stub },
        { provide: PlayerRankService, useValue: stub },
        { provide: DeleteAccReqService, useValue: stub },
        { provide: FeedbackService, useValue: stub },
        { provide: GameOpenService, useValue: stub },
        { provide: MatchPlayerDataService, useValue: stub },
        { provide: RankProgressService, useValue: stub },
        { provide: PlayerRankStateService, useValue: stub },
        { provide: RecentPlayerService, useValue: stub },
        { provide: GameDataTrxnService, useValue: stub },
        { provide: UserAuthProviderService, useValue: stub },
        { provide: AssetDataService, useValue: stub },
        { provide: CarConfigService, useValue: stub },
        { provide: SocketService, useValue: stub },
        { provide: RedisService, useValue: stub },
        { provide: LocalizationService, useValue: stub },
        { provide: AuthService, useValue: stub },
        { provide: MissionBoardService, useValue: stub },
        { provide: MissionProgressService, useValue: stub },
        { provide: InboxService, useValue: stub },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
