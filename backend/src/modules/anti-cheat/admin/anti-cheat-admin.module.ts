import { forwardRef, Module } from '@nestjs/common';
import { ClockModule } from '@/modules/clock/clock.module';
import { RemoteConfigModule } from '@/modules/config/config.module';
import { MatchModule } from '@/modules/match/match.module';
import { MatchSettleModule } from '@/modules/match-settle/match-settle.module';
import { SupportModule } from '@/modules/support/support.module';
import { UserModule } from '@/modules/user/user.module';
import { AntiCheatModule } from '../anti-cheat.module';
import { AntiCheatAdminController } from './anti-cheat-admin.controller';
import { AntiCheatAdminService } from './anti-cheat-admin.service';

/** BF34a #12: ADM-19a/19b anti-cheat review (staff only). */
@Module({
  imports: [
    AntiCheatModule,
    MatchModule,
    ClockModule,
    RemoteConfigModule,
    MatchSettleModule,
    forwardRef(() => SupportModule),
    forwardRef(() => UserModule),
  ],
  controllers: [AntiCheatAdminController],
  providers: [AntiCheatAdminService],
})
export class AntiCheatAdminModule {}
