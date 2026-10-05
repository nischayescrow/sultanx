import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CrewSeasonScore,
  CrewSeasonScoreSchema,
} from './schemas/crew-season-score.schema';
import { CrewSeasonScoreRepository } from './repositories/crew-season-score.repository';
import { CrewSeasonScoreService } from './crew-season-score.service';
import { SeasonModule } from '../season/season.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewModule } from '../crew/crew.module';
import { UserModule } from '../user/user.module';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { CrewConfigModule } from '../crew-config/crew-config.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewSeasonScore.name, schema: CrewSeasonScoreSchema },
    ]),
    SeasonModule,
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewModule),
    forwardRef(() => UserModule),
    forwardRef(() => GameSettingModule),
    CrewConfigModule,
    LocalizationModule,
  ],
  providers: [CrewSeasonScoreService, CrewSeasonScoreRepository],
  exports: [CrewSeasonScoreService],
})
export class CrewSeasonScoreModule {}
