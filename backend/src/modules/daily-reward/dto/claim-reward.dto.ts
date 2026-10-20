import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

/**
 * Claim input for `POST /reward/claim` (JSON body) and the legacy
 * `GET /reward/claim?isBumper=` query. A query string arrives as text, so
 * "true"/"false" (any case) become booleans; anything else is a 400 instead
 * of silently meaning "not bumper".
 */
export class ClaimRewardDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const v = value.trim().toLowerCase();
    if (v === 'true') return true;
    if (v === 'false') return false;
    return value;
  })
  @IsBoolean()
  isBumper?: boolean;
}
