import { Module } from '@nestjs/common';
import { CarService } from './car.service';
import { MongooseModule } from '@nestjs/mongoose';
import { Car, CarSchema } from './schemas/car.schema';
import { CarRepository } from './repository/car.repository';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Car.name, schema: CarSchema }]),
    RedisModule,
  ],
  providers: [CarService, CarRepository],
})
export class CarModule {}
