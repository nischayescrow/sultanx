import { IsString, Matches } from 'class-validator';
import { LedgerQueryDto } from '../../wallet/dto/wallet.dto';

/** ADM-17b ledger page: `asset`, `cursor` (nextCursor), `limit` (1–100, default 20). */
export class PlayerRecordQueryDto extends LedgerQueryDto {}

/** ADM-17a rows: up to 50 comma-separated 10-digit Player IDs. */
export class PlayerSummaryQueryDto {
  @IsString()
  @Matches(/^\d{10}(,\d{10}){0,49}$/, {
    message: 'ids must be 1-50 comma-separated 10-digit Player IDs',
  })
  ids: string;
}
