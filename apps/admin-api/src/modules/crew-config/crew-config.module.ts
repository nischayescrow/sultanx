import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewConfigController } from './crew-config.controller';
import { CrewConfigService } from './crew-config.service';
import { CrewConfigRepository } from './repositories/crew-config.repository';
import { CrewConfig, CrewConfigSchema } from './schemas/crew-config.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewConfig.name, schema: CrewConfigSchema },
    ]),
  ],
  controllers: [CrewConfigController],
  providers: [CrewConfigService, CrewConfigRepository],
  exports: [CrewConfigService],
})
export class CrewConfigModule {}
