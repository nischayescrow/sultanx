import { forwardRef, Module } from '@nestjs/common';
import { PlayerlevelService } from './playerlevel.service';
import { PlayerlevelController } from './playerlevel.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerLevel, PlayerLevelSchema } from './schemas/playerLevel.schema';
import { PlayerLevelRepository } from './repository/playerlevel.repository';
import { UserModule } from '../user/user.module';
import { RewardModule } from '../reward/reward.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerLevel.name, schema: PlayerLevelSchema },
    ]),
    forwardRef(() => UserModule),
    RewardModule
  ],
  controllers: [PlayerlevelController],
  providers: [PlayerlevelService, PlayerLevelRepository],
  exports: [PlayerlevelService],
})
export class PlayerlevelModule {}
