import { forwardRef, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserModule } from '@/modules/user/user.module';
import { GameConfigController } from './game-config.controller';
import { GameConfigService } from './game-config.service';
import { ConfigEntryRepository } from './repositories/config-entry.repository';
import { ConfigEntry, ConfigEntrySchema } from './schemas/config-entry.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ConfigEntry.name, schema: ConfigEntrySchema },
    ]),
    forwardRef(() => UserModule),
  ],
  controllers: [GameConfigController],
  providers: [GameConfigService, ConfigEntryRepository],
  exports: [GameConfigService],
})
export class GameConfigModule {}
