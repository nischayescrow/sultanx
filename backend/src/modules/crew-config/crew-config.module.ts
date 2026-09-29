import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CrewConfig, CrewConfigSchema } from './schemas/crew-config.schema';
import { CrewConfigRepository } from './repositories/crew-config.repository';
import { CrewConfigService } from './crew-config.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CrewConfig.name, schema: CrewConfigSchema },
    ]),
  ],
  providers: [CrewConfigService, CrewConfigRepository],
  exports: [CrewConfigService],
})
export class CrewConfigModule {}
