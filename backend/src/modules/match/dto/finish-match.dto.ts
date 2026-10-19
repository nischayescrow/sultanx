import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

/** Display values; divergence check only (never scored). */
export class ClientSummaryDto {
  @IsInt()
  @Min(0)
  drift_points: number;

  @IsInt()
  @Min(0)
  longest_drift_ms: number;

  @IsInt()
  @Min(0)
  peak_drift_speed_dkmh: number;

  @IsInt()
  @Min(0)
  best_single_drift: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  position?: number | null;
}

/** Contract `FinishRequest`. `disconnected` / `eliminated` are server-decided. */
export class FinishMatchDto {
  @IsIn(['finished', 'quit'])
  exit: 'finished' | 'quit';

  @IsInt()
  @Min(-1)
  last_seq: number;

  @ValidateNested()
  @Type(() => ClientSummaryDto)
  client_summary: ClientSummaryDto;
}
