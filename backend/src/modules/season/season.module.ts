import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LocalizationModule } from '../localization/localization.module';
import { Season, SeasonSchema } from './schemas/season.schema';
import { SeasonRepository } from './repositories/season.repository';
import { SeasonService } from './season.service';
import { SeasonController } from './season.controller';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
    LocalizationModule,
  ],
  controllers: [SeasonController],
  providers: [SeasonRepository, SeasonService],
  exports: [SeasonService],
})
export class SeasonModule {}
