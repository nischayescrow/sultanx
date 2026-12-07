import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewMemberService } from './crew-member.service';
import { CrewMemberRepository } from './repositories/crew-member.repository';
import { CrewMember, CrewMemberSchema } from './schemas/crew-member.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewMember.name, schema: CrewMemberSchema },
    ]),
  ],
  providers: [CrewMemberService, CrewMemberRepository],
  exports: [CrewMemberService],
})
export class CrewMemberModule {}
