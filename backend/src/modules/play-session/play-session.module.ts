import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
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
  ],
  controllers: [PlaySessionController],
  providers: [PlaySessionService, PlaySessionRepository],
  exports: [PlaySessionService],
})
export class PlaySessionModule {}
