import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import { EquippedDecalDto } from '@/modules/car-config/dto/create-car-config.dto';
import { CarStatus } from '../schemas/car.schema';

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

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquippedDecalDto)
  defaultDecalPlacement?: EquippedDecalDto[];
}

export class UpdateCarDto extends PartialType(CreateCarDto) {}
