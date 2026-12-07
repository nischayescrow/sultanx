import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RankConfig, RankConfigSchema } from './schemas/rank-config.schema';
import { RankConfigRepository } from './repository/rank-config.repository';
import { RankConfigService } from './rank-config.service';
import { RankXpCalculatorService } from './rank-xp-calculator.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RankConfig.name, schema: RankConfigSchema },
    ]),
  ],
  providers: [
    RankConfigService,
    RankConfigRepository,
    RankXpCalculatorService,
  ],
  exports: [RankConfigService, RankXpCalculatorService],
})
export class RankConfigModule {}
