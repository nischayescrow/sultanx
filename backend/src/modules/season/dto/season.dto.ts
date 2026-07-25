import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateSeasonDto {
  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  name: CreateLocalizedTextDto;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  startDate: Date;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  endDate: Date;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  weekDurationDays?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  totalWeeks?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateSeasonDto extends PartialType(CreateSeasonDto) {}
