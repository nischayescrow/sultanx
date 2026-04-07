import { forwardRef, Module } from '@nestjs/common';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from './schemas/user.schema';
import { UserRepository } from './repositories/user.repository';
import { GamemodeModule } from '../gamemode/gamemode.module';
import { LeaderboardModule } from '../leaderboard/leaderboard.module';
import { GameSettingModule } from '../game-setting/game-setting.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    forwardRef(() => LeaderboardModule),
    GamemodeModule,
    forwardRef(() => GameSettingModule),
  ],
  controllers: [UserController],
  providers: [UserService, UserRepository],
  exports: [UserService],
})
export class UserModule {}
