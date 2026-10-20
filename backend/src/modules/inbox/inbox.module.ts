import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { LocalizationModule } from '@/modules/localization/localization.module';
import { SocketModule } from '@/modules/socket/socket.module';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';
import { InboxMessageRepository } from './repositories/inbox-message.repository';
import {
  InboxMessage,
  InboxMessageSchema,
} from './schemas/inbox-message.schema';

/** In-game Inbox v1 (P7.18): messages, retention, read state. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: InboxMessage.name, schema: InboxMessageSchema },
    ]),
    ClockModule,
    LocalizationModule,
    forwardRef(() => SocketModule),
  ],
  controllers: [InboxController],
  providers: [InboxService, InboxMessageRepository],
  exports: [InboxService],
})
export class InboxModule {}
