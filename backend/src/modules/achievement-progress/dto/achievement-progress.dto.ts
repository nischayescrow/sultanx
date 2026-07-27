import {
  IsDate,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';

export class CreateAchmtProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsMongoId()
  achievementId: string;

  @IsOptional()
  @IsNumber()
  progress?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  completedAt?: Date | null;
}

export class UpdateAchmtProgressDto extends PartialType(
  CreateAchmtProgressDto,
) {}
