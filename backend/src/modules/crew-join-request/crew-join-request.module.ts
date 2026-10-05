import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewJoinRequestService } from './crew-join-request.service';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';
import {
  CrewJoinRequest,
  CrewJoinRequestSchema,
} from './schemas/crew-join-request.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewJoinRequest.name, schema: CrewJoinRequestSchema },
    ]),
  ],
  providers: [CrewJoinRequestService, CrewJoinRequestRepository],
  exports: [CrewJoinRequestService],
})
export class CrewJoinRequestModule {}
