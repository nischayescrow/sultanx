import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RemoteConfigModule } from '../config/config.module';
import { UserModule } from '@/modules/user/user.module';
import {
  AbAutostopRule,
  AbAutostopRuleSchema,
  AbDecision,
  AbDecisionSchema,
  AbExperimentSpec,
  AbExperimentSpecSchema,
  AbVariantNote,
  AbVariantNoteSchema,
} from './schemas/ab-admin.schemas';
import { AbAdminRepository } from './ab-admin.repository';
import { AbAdminService } from './ab-admin.service';
import { AbAdminController } from './ab-admin.controller';

/** M26 A/B governance: specs, verdicts, decision log, auto-stop rules (§65 M2). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AbExperimentSpec.name, schema: AbExperimentSpecSchema },
      { name: AbVariantNote.name, schema: AbVariantNoteSchema },
      { name: AbDecision.name, schema: AbDecisionSchema },
      { name: AbAutostopRule.name, schema: AbAutostopRuleSchema },
    ]),
    RemoteConfigModule,
    // AdminGuard needs UserService.
    forwardRef(() => UserModule),
  ],
  controllers: [AbAdminController],
  providers: [AbAdminRepository, AbAdminService],
})
export class AbAdminModule {}
