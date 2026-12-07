import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssetDataModule } from '../asset-data/asset-data.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';
import { CarController } from './car.controller';
import { CarService } from './car.service';
import { CarRepository } from './repositories/car.repository';
import { Car, CarSchema } from './schemas/car.schema';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Car.name, schema: CarSchema }]),
    LocalizationModule,
    RedisModule,
    forwardRef(() => AssetDataModule),
  ],
  controllers: [CarController],
  providers: [CarService, CarRepository],
  exports: [CarService],
})
export class CarModule {}
