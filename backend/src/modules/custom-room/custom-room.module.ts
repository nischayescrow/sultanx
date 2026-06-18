import { Module } from '@nestjs/common';
import { CustomRoomService } from './custom-room.service';
import { CustomRoomController } from './custom-room.controller';
import { MatchPlayerDataRepository } from '../match-player-data/repositories/match-player-data.repository';
import { MatchPlayerDataModule } from '../match-player-data/match-player-data.module';
import { CustomeRoomRepository } from './repository/custom-room.repository';
import { MongooseModule } from '@nestjs/mongoose';
import {
  MatchPlayerData,
  MatchPlayerDataSchema,
} from '../match-player-data/schemas/match-players-data.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MatchPlayerData.name, schema: MatchPlayerDataSchema },
    ]),
  ],
  controllers: [CustomRoomController],
  providers: [CustomRoomService, CustomeRoomRepository],
  exports: [CustomRoomService],
})
export class CustomRoomModule {}
