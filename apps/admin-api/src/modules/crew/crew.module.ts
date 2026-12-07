import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewConfigModule } from '../crew-config/crew-config.module';
import { CrewJoinRequestModule } from '../crew-join-request/crew-join-request.module';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewSeasonScoreModule } from '../crew-season-score/crew-season-score.module';
import { SeasonModule } from '../season/season.module';
import { UserModule } from '../user/user.module';
import { CrewController } from './crew.controller';
import { CrewService } from './crew.service';
import { CrewRepository } from './repositories/crew.repository';
import { Crew, CrewSchema } from './schemas/crew.schema';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Crew.name, schema: CrewSchema }]),
    CrewConfigModule,
    CrewMemberModule,
    CrewJoinRequestModule,
    CrewSeasonScoreModule,
    SeasonModule,
    UserModule,
  ],
  controllers: [CrewController],
  providers: [CrewService, CrewRepository],
  exports: [CrewService],
})
export class CrewModule {}
