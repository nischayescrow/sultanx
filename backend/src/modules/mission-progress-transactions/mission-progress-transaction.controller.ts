import { Controller } from '@nestjs/common';
import { MissionProgressTransactionService } from './mission-progress-transaction.service';

@Controller('mission-progress-transactions')
export class MissionProgressTransactionController {
  constructor(
    private readonly trxnService: MissionProgressTransactionService,
  ) {}
}
