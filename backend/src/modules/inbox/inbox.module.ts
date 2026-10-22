import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  InboxMessage,
  InboxMessageSchema,
} from '../game-config/driftgame/inbox/schemas/inbox-message.schema';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';
import { InboxRepository } from './repositories/inbox.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: InboxMessage.name, schema: InboxMessageSchema },
    ]),
  ],
  controllers: [InboxController],
  providers: [InboxService, InboxRepository],
  exports: [InboxService],
})
export class InboxModule {}
