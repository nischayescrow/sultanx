import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlayerBlock, PlayerBlockSchema } from './schemas/player-block.schema';
import { PlayerBlockRepository } from './repositories/player-block.repository';
import { PlayerBlockService } from './player-block.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PlayerBlock.name, schema: PlayerBlockSchema },
    ]),
  ],
  providers: [PlayerBlockService, PlayerBlockRepository],
  exports: [PlayerBlockService],
})
export class PlayerBlockModule {}
