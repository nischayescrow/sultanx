import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FriendReqService } from './friend-req.service';
import { FriendReqRepository } from './repositories/friend-req.repository';
import { FriendReq, FriendReqSchema } from './schemas/friend-req.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FriendReq.name, schema: FriendReqSchema },
    ]),
  ],
  providers: [FriendReqService, FriendReqRepository],
  exports: [FriendReqService],
})
export class FriendReqModule {}
