import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { CarStatus } from '../schemas/car.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateCarDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsNumber()
  assetId: number;

  @IsOptional()
  @IsEnum(CarStatus)
  status?: CarStatus;
}

export class UpdateCarDto extends PartialType(CreateCarDto) {}
