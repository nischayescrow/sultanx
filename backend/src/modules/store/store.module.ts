import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { GameDataModule } from '../game-data/game-data.module';
import { RedisModule } from '../redis/redis.module';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { StoreRepository } from './repositories/store.repository';
import { Store, StoreSchema } from './schemas/store.schema';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Store.name, schema: StoreSchema }]),
    forwardRef(() => GameDataModule),
    RedisModule,
  ],
  controllers: [StoreController],
  providers: [StoreService, StoreRepository],
  exports: [StoreService],
})
export class StoreModule {}
