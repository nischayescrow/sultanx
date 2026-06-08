import { forwardRef, Module } from '@nestjs/common';
import { ClientConfigService } from './client-config.service';
import { ClientConfigController } from './client-config.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ClientConfig,
  ClientConfigSchema,
} from './schemas/client-config.schema';
import { ClientConfigRepository } from './repositories/client-config.repository';
import { RedisModule } from '../redis/redis.module';
import { LocalizationModule } from '../localization/localization.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClientConfig.name, schema: ClientConfigSchema },
    ]),
    forwardRef(() => RedisModule),
    LocalizationModule,
    forwardRef(() => GameSettingModule),
  ],
  controllers: [ClientConfigController],
  providers: [ClientConfigService, ClientConfigRepository],
  exports: [ClientConfigService],
})
export class ClientConfigModule {}
