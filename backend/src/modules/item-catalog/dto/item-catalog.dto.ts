import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** ADM-15c Approve: the approver's password is asked again (decision 2026-10-22). */
export class PriceChangeApproveDto {
  @IsString()
  @MaxLength(128)
  password: string;

  /** DriftGame keeps 3–500 characters (`decideBody`). */
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason?: string;
}

/** ADM-15c Reject: a reason for the audit log. */
export class PriceChangeRejectDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

/** Art key the client ships (DriftGame `ART_KEY_PATTERN`). */
const ART_KEY = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

/** ADM-15 › Defaults: `starter.default_photo` / `starter.default_frame`. */
export class CatalogDefaultsDto {
  @IsString()
  @Matches(ART_KEY)
  default_photo: string;

  @IsString()
  @Matches(ART_KEY)
  default_frame: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
