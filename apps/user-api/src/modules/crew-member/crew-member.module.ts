import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewMember, CrewMemberSchema } from './schemas/crew-member.schema';
import { CrewMemberRepository } from './repositories/crew-member.repository';
import { CrewMemberService } from './crew-member.service';
import { UserModule } from '../user/user.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewMember.name, schema: CrewMemberSchema },
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => GameSettingModule),
  ],
  providers: [CrewMemberService, CrewMemberRepository],
  exports: [CrewMemberService],
})
export class CrewMemberModule {}
