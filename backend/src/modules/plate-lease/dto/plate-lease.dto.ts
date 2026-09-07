import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNumber,
  Min,
} from 'class-validator';
import { PlateLeaseSource } from '../schemas/plate-lease-registry.schema';

export class RevokePlateLeaseDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  plateAssetId: number;
}

export class GrantPlateLeaseDto {
  @IsMongoId()
  userId: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  plateAssetId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  seasonId: number;

  @Type(() => Date)
  @IsDate()
  expiresAt: Date;

  @IsEnum(PlateLeaseSource)
  source: PlateLeaseSource;
}
