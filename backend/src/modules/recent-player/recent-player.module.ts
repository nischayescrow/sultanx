import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RecentPlayerService } from './recent-player.service';
import { RecentPlayerRepository } from './repositories/recent-player.repository';
import {
  RecentPlayer,
  RecentPlayerSchema,
} from './schemas/recent-player.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RecentPlayer.name, schema: RecentPlayerSchema },
    ]),
  ],
  providers: [RecentPlayerService, RecentPlayerRepository],
  exports: [RecentPlayerService],
})
export class RecentPlayerModule {}
