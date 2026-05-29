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
  equipped_avatarFrame?: string;

  @IsOptional()
  @IsString()
  equipped_character?: string;

  @IsOptional()
  @IsString()
  equipped_nameFrame?: string;

  @IsOptional()
  @IsString()
  equipped_title?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  equipped_badges?: string[];
}
