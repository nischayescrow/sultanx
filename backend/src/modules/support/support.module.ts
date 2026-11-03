import { Module } from '@nestjs/common';
import { SupportController } from './support.controller';

/** ADM-20 / ADM-21 / ADM-17b on DriftGame's Customer Support API (M13). */
@Module({
  controllers: [SupportController],
})
export class SupportModule {}
