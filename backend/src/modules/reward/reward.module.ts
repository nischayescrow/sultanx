import { Module } from '@nestjs/common';
import { RewardService } from './reward.service';
import { RewardController } from './reward.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Reward, RewardSchema } from './schemas/reward.schema';
import { RewardRepository } from './repositories/reward.repository';
import { RewardItemModule } from '../reward-item/reward-item.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Reward.name, schema: RewardSchema }]),
    RewardItemModule,
  ],
  controllers: [RewardController],
  providers: [RewardService, RewardRepository],
  exports: [RewardService],
})
export class RewardModule {}
