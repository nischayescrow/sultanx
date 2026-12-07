import { IsMongoId, IsNotEmpty, IsObject, IsOptional } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

export class CreateAchievementProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsOptional()
  @IsObject()
  tasks?: Record<string, { value?: number; unlockedTiers?: number[] }>;
}

export class UpdateAchievementProgressDto extends PartialType(
  CreateAchievementProgressDto,
) {}

// DriftGame-compatible aliases.
export {
  CreateAchievementProgressDto as CreateAchmtProgressDto,
  UpdateAchievementProgressDto as UpdateAchmtProgressDto,
};
