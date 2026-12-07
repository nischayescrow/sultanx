import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { NotifModule } from '@/modules/notif/notif.module';
import { PlaySessionController } from './play-session.controller';
import { PlaySessionService } from './play-session.service';
import { PlaySessionRepository } from './repositories/play-session.repository';
import { PlaySession, PlaySessionSchema } from './schemas/play-session.schema';

/** Server-owned play sessions for win streaks (Handoff #3). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlaySession.name, schema: PlaySessionSchema },
    ]),
    ClockModule,
    // Session-start device time zone (M07).
    forwardRef(() => NotifModule),
  ],
  controllers: [PlaySessionController],
  providers: [PlaySessionService, PlaySessionRepository],
  exports: [PlaySessionService],
})
export class PlaySessionModule {}
