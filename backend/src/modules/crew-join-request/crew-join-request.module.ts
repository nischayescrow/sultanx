import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CrewJoinRequest,
  CrewJoinRequestSchema,
} from './schemas/crew-join-request.schema';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';
import { CrewJoinRequestService } from './crew-join-request.service';
import { CrewMemberModule } from '../crew-member/crew-member.module';
import { CrewModule } from '../crew/crew.module';
import { UserModule } from '../user/user.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewJoinRequest.name, schema: CrewJoinRequestSchema },
    ]),
    forwardRef(() => CrewMemberModule),
    forwardRef(() => CrewModule),
    forwardRef(() => UserModule),
    forwardRef(() => GameSettingModule),
  ],
  providers: [CrewJoinRequestService, CrewJoinRequestRepository],
  exports: [CrewJoinRequestService],
})
export class CrewJoinRequestModule {}
