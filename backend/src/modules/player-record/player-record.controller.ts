import { Controller, Get, Param, Query } from '@nestjs/common';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '../user/schemas/user.schema';
import { PlayerRecordService } from './player-record.service';
import {
  PlayerRecordQueryDto,
  PlayerSummaryQueryDto,
} from './dto/player-record.dto';

/**
 * BF34a #10 + NEW-9 · ADM-17a/17b Player record (Support + Admin), read
 * only. Grant Rename Card by player lives in SupportAdminController.
 */
@Controller('support/admin/players')
export class PlayerRecordController {
  constructor(private readonly records: PlayerRecordService) {}

  /** ADM-17a rows for the admin search results. Declared before `:playerId`. */
  @AdminRead(UserRole.SUPPORT)
  @Get('summary')
  summary(@Query() q: PlayerSummaryQueryDto) {
    return this.records.summary(q.ids.split(','));
  }

  /** ADM-17b: the record plus one ledger page (`asset`, `cursor`, `limit`). */
  @AdminRead(UserRole.SUPPORT)
  @Get(':playerId/record')
  record(
    @Param('playerId') playerId: string,
    @Query() q: PlayerRecordQueryDto,
  ) {
    return this.records.record(playerId, q);
  }
}
