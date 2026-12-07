import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const COUNTRY = /^[A-Za-z]{3}$/;
const CODE = /^[A-Za-z]?$/;
const DIGITS = /^\d{1,5}$/;

export class PlateSearchQueryDto {
  @IsString()
  @Matches(COUNTRY)
  country: string;

  @IsOptional()
  @IsString()
  @Matches(CODE)
  code?: string;

  @IsString()
  @Matches(DIGITS)
  number: string;
}

/** STO-23 direct buy: the server prices it; the client sends no price. */
export class BuyPlateDto extends PlateSearchQueryDto {
  @IsIn(['RC', 'RG'])
  currency: 'RC' | 'RG';

  @IsString()
  @Length(8, 80)
  idempotencyKey: string;
}

/** STO-23b: the next numbered copy of a drop plate (RC). */
export class BuyEditionDto {
  @IsString()
  @Length(5, 40)
  key: string;

  @IsString()
  @Length(8, 80)
  idempotencyKey: string;
}

export class HoldersQueryDto {
  @IsOptional()
  @IsString()
  @Matches(COUNTRY)
  country?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

// ------------------------------------------------------------------ admin

/** #21: place a plate ID in Direct buy or Crown (Edition comes from a drop). */
export class SetSegmentDto extends PlateSearchQueryDto {
  @IsIn(['direct', 'crown'])
  segment: 'direct' | 'crown';
}

export class LadderStepDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  copies: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  price: number;
}

export class DropPlateDto extends PlateSearchQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  copies: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => LadderStepDto)
  ladder: LadderStepDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  featured?: number;
}

/** #23, #28: a Plate Drop Day (defaults: next Sunday 8 PM GST, 72 h). */
export class CreateDropDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => DropPlateDto)
  plates: DropPlateDto[];

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startsAt?: Date;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(168)
  windowHours?: number;
}
