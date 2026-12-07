import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CarConfigService } from './car-config.service';
import { CarConfigRepository } from './repositories/car-config.repository';
import { CarConfig, CarConfigSchema } from './schemas/car-config.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CarConfig.name, schema: CarConfigSchema },
    ]),
  ],
  providers: [CarConfigService, CarConfigRepository],
  exports: [CarConfigService],
})
export class CarConfigModule {}
