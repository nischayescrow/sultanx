import { Module, forwardRef } from '@nestjs/common';
import { QueueService } from './queue.service';
import { GameDataTrxnWorker } from './workers/gameDataTrxn.worker';
import { PresenceReaperWorker } from './workers/presence-reaper.worker';
import { GameDataTrxnModule } from '@/modules/game-data-transaction/game-data-transaction.module';
import { SocketModule } from '@/modules/socket/socket.module';

@Module({
  imports: [GameDataTrxnModule, forwardRef(() => SocketModule)],
  providers: [QueueService, GameDataTrxnWorker, PresenceReaperWorker],
  exports: [QueueService],
})
export class QueueModule {}
