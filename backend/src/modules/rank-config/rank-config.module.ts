import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RankConfig, RankConfigSchema } from './schemas/rank-config.schema';
import { RankConfigRepository } from './repository/rank-config.repository';
import { RankConfigService } from './rank-config.service';
import { RankConfigController } from './rank-config.controller';
import { RankXpCalculatorService } from './rank-xp-calculator.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RankConfig.name, schema: RankConfigSchema },
    ]),
  ],
  controllers: [RankConfigController],
  providers: [
    RankConfigService,
    RankConfigRepository,
    RankXpCalculatorService,
  ],
  exports: [RankConfigService, RankXpCalculatorService],
})
export class RankConfigModule {}
