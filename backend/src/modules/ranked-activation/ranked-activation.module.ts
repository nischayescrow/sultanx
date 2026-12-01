import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import {
  ConfigEntry,
  ConfigEntrySchema,
} from '@/modules/config/schemas/config-entry.schema';
import { UserModule } from '@/modules/user/user.module';
import { Match, MatchSchema } from '@/modules/match/schemas/match.schema';
import { RankedActivationController } from './ranked-activation.controller';
import { RankedActivationAlertJob } from './ranked-activation.job';
import { RankedActivationService } from './ranked-activation.service';
import {
  RankedActivationEvent,
  RankedActivationEventSchema,
} from './schemas/ranked-activation-event.schema';

/** BF34b NEW-2: ADM-04 ranked activation (bar, approval record, LEAD alert). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Match.name, schema: MatchSchema },
      { name: ConfigEntry.name, schema: ConfigEntrySchema },
      { name: RankedActivationEvent.name, schema: RankedActivationEventSchema },
    ]),
    ClockModule,
    RemoteConfigModule,
    forwardRef(() => UserModule),
  ],
  controllers: [RankedActivationController],
  providers: [RankedActivationService, RankedActivationAlertJob],
  exports: [RankedActivationService],
})
export class RankedActivationModule {}
