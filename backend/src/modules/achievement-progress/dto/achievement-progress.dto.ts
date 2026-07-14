import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';

export class CreateAchievementProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsMongoId()
  achievementId: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  progress?: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  completedAt?: Date | null;
}

export class UpdateAchievementProgressDto extends PartialType(
  CreateAchievementProgressDto,
) {}

// DriftGame-compatible aliases.
export {
  CreateAchievementProgressDto as CreateAchmtProgressDto,
  UpdateAchievementProgressDto as UpdateAchmtProgressDto,
};
