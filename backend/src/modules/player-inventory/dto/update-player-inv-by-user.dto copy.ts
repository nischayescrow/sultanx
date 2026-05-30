import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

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
  @IsArray()
  @ArrayMaxSize(3)
  equipped_badges?: number[];
}
