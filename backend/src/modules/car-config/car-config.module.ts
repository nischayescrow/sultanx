import { Module } from '@nestjs/common';
import { CarInventoryService } from './car-config.service';
import { CarInventoryController } from './car-config.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { CarConfig, CarConfigSchema } from './schema/car-config.schema';
import { CarConfigRepository } from './repository/car-config.repository';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: CarConfig.name,
        schema: CarConfigSchema,
      },
    ]),
    RedisModule,
  ],
  controllers: [CarInventoryController],
  providers: [CarInventoryService, CarConfigRepository],
  exports: [CarInventoryService],
})
export class CarInventoryModule {}
