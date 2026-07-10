import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Types } from 'mongoose';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { Type } from 'class-transformer';

export class CreateAchmDocDto {
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  name: CreateLocalizedTextDto;

  @IsOptional()
  @IsString()
  gameMode?: string;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  requiredTask: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsNumber()
  requiredAmount: number;

  @IsNotEmpty()
  @IsString()
  rewardId: string;
}

export class UpdateAchmDocDto extends PartialType(CreateAchmDocDto) {}
