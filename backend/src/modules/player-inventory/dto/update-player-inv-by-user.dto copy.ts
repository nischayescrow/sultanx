import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class UpdatePlayerInvByUserDto {
  @IsOptional()
  @IsString()
  equipped_avatarFrame?: number;

  @IsOptional()
  @IsString()
  equipped_character?: number;

  @IsOptional()
  @IsString()
  equipped_nameFrame?: number;

  @IsOptional()
  @IsString()
  equipped_title?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  equipped_badges?: number[];
}
