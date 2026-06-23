import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { CarLockedStatus, CarStatus } from '../schemas/car.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateCarDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsNumber()
  topSpeed: number;

  @IsNotEmpty()
  @IsNumber()
  breaking: number;

  @IsNotEmpty()
  @IsNumber()
  fuel: number;

  @IsNotEmpty()
  @IsEnum(CarLockedStatus)
  locked: number;

  @IsNotEmpty()
  @IsNumber()
  unlockedAtLevel: number;

  @IsOptional()
  @IsEnum(CarStatus)
  status?: CarStatus;
}

export class UpdateCarDto extends PartialType(CreateCarDto) {}
