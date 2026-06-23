import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

export class EquippedBadgesDto {
  @IsOptional()
  @IsNumber()
  1: number | null;

  @IsOptional()
  @IsNumber()
  2: number | null;

  @IsOptional()
  @IsNumber()
  3: number | null;
}

export class UpdatePlayerInvByUserDto {
  @IsOptional()
  @IsNumber()
  equipped_avatarFrame?: number;

  @IsOptional()
  @IsNumber()
  equipped_character?: number;

  @IsOptional()
  @IsNumber()
  equipped_nameFrame?: number;

  @IsOptional()
  @IsNumber()
  equipped_title?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedBadgesDto)
  equipped_badges?: EquippedBadgesDto;

  @IsOptional()
  @IsNumber()
  eqpCar?: number;
}
