import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RemoteConfigModule } from '../config/config.module';
import { ClockModule } from '../clock/clock.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { User, UserSchema } from '../user/schemas/user.schema';
import { AbHooksService } from './ab-hooks.service';

/** BF16: server-side A/B arms (EX-006 / 007 / 013) for M04, MF5 and M19. */
@Module({
  imports: [
    RemoteConfigModule,
    ClockModule,
    forwardRef(() => AnalyticsModule),
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
  ],
  providers: [AbHooksService],
  exports: [AbHooksService],
})
export class AbHooksModule {}
