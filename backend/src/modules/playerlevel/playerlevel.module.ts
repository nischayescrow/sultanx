import { Module } from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import { PlayerlevelController } from './playerlevel.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerLevel, PlayerLevelSchema } from './schemas/playerLevel.schema';
import { PlayerLevelRepository } from './repository/playerlevel.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerLevel.name, schema: PlayerLevelSchema },
    ]),
  ],
  controllers: [PlayerlevelController],
  providers: [PlayerlevelService, PlayerLevelRepository],
  exports: [PlayerlevelService],
})
export class PlayerlevelModule {}