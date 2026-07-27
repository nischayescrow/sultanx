import { IsDate, IsMongoId, IsNotEmpty, IsNumber } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';

export class CreateLevelProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  prevLevel: number;

  @IsNotEmpty()
  @IsNumber()
  currentLevel: number;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changedAt: Date;

  @IsNotEmpty()
  @IsMongoId()
  gameDataTrnxId: string;
}

export class UpdateLevelProgressDto extends PartialType(
  CreateLevelProgressDto,
) {}
