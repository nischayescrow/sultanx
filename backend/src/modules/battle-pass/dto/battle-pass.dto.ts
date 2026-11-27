import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

const PASS_ID = /^[A-Z0-9_]{1,16}$/;
/** Client purchase key (uuid or similar): a retry with the same key is one purchase. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9:_-]{8,80}$/;

/** `POST /battle-pass/claim-all`; base of the other bodies. */
export class PassRefDto {
  @IsString()
  @Matches(PASS_ID)
  passId: string;
}

/** `POST /battle-pass/claim` */
export class ClaimTierDto extends PassRefDto {
  @IsIn(['free', 'premium'])
  track: 'free' | 'premium';

  @IsInt()
  @Min(1)
  @Max(50)
  tier: number;
}

/** `POST /battle-pass/premium` and `/battle-pass/premium-plus` (PRG-08) */
export class BuyPremiumDto extends PassRefDto {
  @IsString()
  @Matches(IDEMPOTENCY_KEY)
  idempotencyKey: string;
}

/** `POST /battle-pass/catch-up` (PRG-09). BF30: no 10-tier pack. */
export class BuyCatchUpDto extends BuyPremiumDto {
  @IsIn(['1', '5', 'rest'])
  option: '1' | '5' | 'rest';
}

/** `POST /battle-pass/dev/grant` (dev-only; 404 in production). */
export class DevGrantDto extends PassRefDto {
  @IsOptional()
  @IsBoolean()
  premium?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  tiers?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  bpxp?: number;
}
