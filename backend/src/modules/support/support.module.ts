import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SuspensionRepository } from './repositories/suspension.repository';
import { Suspension, SuspensionSchema } from './schemas/suspension.schema';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

/**
 * ADM-20 / ADM-21 / ADM-17b on DriftGame's Customer Support API (M13), plus
 * a read-only view of `suspensions` for the Users unblock rule.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Suspension.name, schema: SuspensionSchema },
    ]),
  ],
  controllers: [SupportController],
  providers: [SupportService, SuspensionRepository],
  exports: [SupportService],
})
export class SupportModule {}
