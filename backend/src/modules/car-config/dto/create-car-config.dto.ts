import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateCarConfigDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsString()
  baseCarId: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  acquiredAt: Date;

  @IsOptional()
  @IsString()
  decal: string;

  @IsOptional()
  @IsString()
  rims: string;
}

export class UpdateCarConfigDto extends PartialType(CreateCarConfigDto) {}
