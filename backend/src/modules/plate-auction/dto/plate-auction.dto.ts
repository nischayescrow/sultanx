import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';

export class CreatePlateAuctionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  plateAssetId: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  seasonId?: number;

  @IsOptional()
  @Type(() => Date)
  startsAt?: Date;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  durationHours?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  reservePrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  minBid?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  bidIncrement?: number;
}

export class UpdatePlateAuctionDto extends PartialType(CreatePlateAuctionDto) {}
