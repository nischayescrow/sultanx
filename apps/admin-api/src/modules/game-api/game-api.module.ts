import { Global, Module } from '@nestjs/common';
import { GameApiService } from './game-api.service';

/** DriftGame admin API client, shared by the modules that write game data. */
@Global()
@Module({
  providers: [GameApiService],
  exports: [GameApiService],
})
export class GameApiModule {}
