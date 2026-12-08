import { forwardRef, Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Crew, CrewSchema } from './schemas/crew.schema';
import {
  CrewNameBlock,
  CrewNameBlockSchema,
} from './schemas/crew-name-block.schema';
import { CrewRepository } from './repositories/crew.repository';
import { CrewService } from './crew.service';
import { CrewController } from './crew.controller';
import { CrewAdminController } from './crew-admin.controller';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewJoinRequestModule } from '../crew-join-request/crew-join-request.module';
import { CrewSeasonScoreModule } from '../crew-season-score/crew-season-score.module';
import { SeasonModule } from '../season/season.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CrewConfigModule } from '../crew-config/crew-config.module';
import { UserModule } from '../user/user.module';
import { SocketModule } from '../socket/socket.module';
import { RemoteConfigModule } from '../config/config.module';
import { CrewChatModule } from '../crew-chat/crew-chat.module';
import { AccountPurgeModule } from '../account-purge/account-purge.module';
import { AccountPurgeRegistry } from '../account-purge/account-purge.registry';
import { AnalyticsModule } from '../analytics/analytics.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Crew.name, schema: CrewSchema },
      { name: CrewNameBlock.name, schema: CrewNameBlockSchema },
    ]),
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewJoinRequestModule),
    forwardRef(() => CrewSeasonScoreModule),
    SeasonModule,
    LocalizationModule,
    forwardRef(() => GameSettingModule),
    CrewConfigModule,
    forwardRef(() => UserModule),
    forwardRef(() => SocketModule),
    RemoteConfigModule,
    forwardRef(() => CrewChatModule),
    AccountPurgeModule,
    forwardRef(() => AnalyticsModule), // EV-025 crew events from the server
  ],
  // EV-025: the admin panel's crew changes (create, delete, remove member).
  controllers: [CrewAdminController, CrewController],
  providers: [CrewService, CrewRepository],
  exports: [CrewService],
})
export class CrewModule implements OnModuleInit {
  constructor(
    private readonly purge: AccountPurgeRegistry,
    private readonly crewService: CrewService,
  ) {}

  onModuleInit() {
    // M11: membership, join requests, invites, Crew Chat messages.
    this.purge.register('crew', ({ userId }) =>
      this.crewService.purgeMember(userId),
    );
  }
}
