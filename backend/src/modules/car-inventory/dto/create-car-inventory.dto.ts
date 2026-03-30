import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateCarInventoryDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsString()
  base_car_id: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  acquiredAt: Date;

  @IsOptional()
  @IsBoolean()
  is_equipped: boolean;

  @IsOptional()
  @IsString()
  tyer_type: string;

  @IsOptional()
  @IsString()
  paint: string;

  @IsOptional()
  @IsString()
  decal: string;

  @IsOptional()
  @IsNumber()
  engine: number;

  @IsOptional()
  @IsString()
  rims: string;

  @IsOptional()
  @IsString()
  tune_stance: number;

  @IsOptional()
  @IsString()
  front_bumper: string;

  @IsOptional()
  @IsString()
  rear_bumper: string;

  @IsOptional()
  @IsString()
  grill: string;

  @IsOptional()
  @IsString()
  hoods: string;

  @IsOptional()
  @IsString()
  roof_parts: string;

  @IsOptional()
  @IsString()
  spoiler: string;
}
