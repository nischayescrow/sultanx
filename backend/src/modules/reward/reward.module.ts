import { forwardRef, Module } from '@nestjs/common';
import { RewardService } from './reward.service';
import { RewardController } from './reward.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Reward, RewardSchema } from './schemas/reward.schema';
import { RewardRepository } from './repositories/reward.repository';
import { ItemModule } from '../item/item.module';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Reward.name, schema: RewardSchema }]),
    ItemModule,
    forwardRef(() => RedisModule),
    LocalizationModule,
  ],
  controllers: [RewardController],
  providers: [RewardService, RewardRepository],
  exports: [RewardService],
})
export class RewardModule {}
