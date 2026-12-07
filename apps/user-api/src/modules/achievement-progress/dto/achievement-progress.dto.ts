import { IsMongoId, IsNotEmpty, IsOptional, IsObject } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

export class CreateAchmtProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsOptional()
  @IsObject()
  tasks?: Record<string, { value?: number; unlockedTiers?: number[] }>;
}

export class UpdateAchmtProgressDto extends PartialType(
  CreateAchmtProgressDto,
) {}
