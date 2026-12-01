import { Controller, Get, Param, Query } from '@nestjs/common';
import * as z from 'zod';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '../user/schemas/user.schema';
import { PlayerRecordService } from './player-record.service';
import {
  PlayerRecordQueryDto,
  PlayerSummaryQueryDto,
} from './dto/player-record.dto';

/** §106 history page: nothing else is accepted (strict). */
const historyQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.iso.datetime().optional(),
});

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

  /**
   * Maulik §106 (Ashish §66): Support's "Captain's history": this Captain's
   * moderation audit rows only. SUPPORT and the roles with Players access
   * (LIVE_OPS, DESIGN, QA); the full audit log (ADM-39) stays closed to
   * Support.
   */
  @AdminRead(UserRole.SUPPORT, UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.QA)
  @Get(':playerId/history')
  history(
    @Param('playerId') playerId: string,
    @Query() raw: Record<string, unknown>,
  ) {
    const q = parseBody(historyQuery, raw ?? {});
    return this.records.history(playerId, {
      limit: q.limit,
      before: q.before ? new Date(q.before) : undefined,
    });
  }
}
