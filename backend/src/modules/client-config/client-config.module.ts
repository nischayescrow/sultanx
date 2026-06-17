import { Module } from '@nestjs/common';
import { ClientConfigService } from './client-config.service';
import { ClientConfigController } from './client-config.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ClientConfig,
  ClientConfigSchema,
} from './schemas/client-config.schema';
import { ClientConfigRepository } from './repositories/client-config.repository';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClientConfig.name, schema: ClientConfigSchema },
    ]),
    LocalizationModule,
    RedisModule,
  ],
  controllers: [ClientConfigController],
  providers: [ClientConfigService, ClientConfigRepository],
  exports: [ClientConfigService],
})
export class ClientConfigModule {}
