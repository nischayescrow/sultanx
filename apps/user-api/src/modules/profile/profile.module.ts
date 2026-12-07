import { forwardRef, Module } from '@nestjs/common';
import { AssetDataModule } from '../assetData/assetData.module';
import { ClockModule } from '../clock/clock.module';
import { RemoteConfigModule } from '../config/config.module';
import { CrewModule } from '../crew/crew.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { PlayerInventoryModule } from '../player-inventory/player-inventory.module';
import { PlayerRankStateModule } from '../player-rank-state/player-rank-state.module';
import { RewardGrantModule } from '../reward-grant/reward-grant.module';
import { UserModule } from '../user/user.module';
import { WalletModule } from '../wallet/wallet.module';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';
import { PlayerBlockModule } from '../player-block/player-block.module';
import { FriendsModule } from '../friend-req/friends.module';
import { RenameCardCreditsModule } from '../rename-card/rename-card-credits.module';

/** Profile read model, Statistics and Match History (M09). */
@Module({
  imports: [
    AssetDataModule,
    PlayerBlockModule,
    ClockModule,
    RemoteConfigModule,
    GamemodeModule,
    GameSettingModule,
    forwardRef(() => UserModule),
    forwardRef(() => PlayerInventoryModule),
    forwardRef(() => CrewModule),
    forwardRef(() => CrewMemberModule),
    forwardRef(() => PlayerRankStateModule),
    forwardRef(() => WalletModule),
    forwardRef(() => MatchPlayerDataModule),
    forwardRef(() => RewardGrantModule),
    forwardRef(() => FriendsModule),
    RenameCardCreditsModule,
  ],
  controllers: [ProfileController],
  providers: [ProfileService],
  exports: [ProfileService],
})
export class ProfileModule {}
