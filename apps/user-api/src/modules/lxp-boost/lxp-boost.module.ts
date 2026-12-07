import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LxpBoost, LxpBoostSchema } from './schemas/lxp-boost.schema';
import { LxpBoostRepository } from './repositories/lxp-boost.repository';
import { LxpBoostService } from './lxp-boost.service';

/** Timed LXP multipliers (P5.2.5). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: LxpBoost.name, schema: LxpBoostSchema },
    ]),
  ],
  providers: [LxpBoostService, LxpBoostRepository],
  exports: [LxpBoostService],
})
export class LxpBoostModule {}
