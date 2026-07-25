import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Season, SeasonSchema } from './schemas/season.schema';
import { SeasonRepository } from './repositories/season.repository';
import { SeasonService } from './season.service';
// FUTURE: re-enable with AppModule when season APIs resume
// import { SeasonController } from './season.controller';

/**
 * Isolated for now — not registered in AppModule.
 * Re-enable AppModule import + controller when battle-pass work resumes.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Season.name, schema: SeasonSchema }]),
  ],
  // controllers: [SeasonController],
  providers: [SeasonService, SeasonRepository],
  exports: [SeasonService],
})
export class SeasonModule {}
