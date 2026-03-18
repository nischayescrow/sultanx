import { PartialType } from '@nestjs/mapped-types';
import {
  DriftTunningSettingDto,
  GamePlaySettingDto,
  GraphicsSettingDto,
  SoundSettingDto,
} from 'src/modules/game-setting/dto/create-game-setting.dto';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  AccelerationPaddle,
  GameControlType,
  Transmission,
} from '../schemas/game-setting.schema';

export class UpdateGamePlaySettingDto extends PartialType(GamePlaySettingDto) {}
export class UpdateGraphicsSettingDto extends PartialType(GraphicsSettingDto) {}
export class UpdateSoundSettingDto extends PartialType(SoundSettingDto) {}
export class UpdateDriftTunningSettingDto extends PartialType(
  DriftTunningSettingDto,
) {}

export class UpdateControlSettingDto {
  @IsOptional()
  @IsNotEmpty()
  @IsEnum(AccelerationPaddle)
  acceleration_paddle?: AccelerationPaddle;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(Transmission)
  transmission?: Transmission;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  sensitivity?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(10)
  @Max(100)
  char_look_sensitivity?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(10)
  @Max(100)
  char_camera_sensitivity?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(GameControlType)
  game_control_type?: GameControlType;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateDriftTunningSettingDto)
  drift_tunning?: UpdateDriftTunningSettingDto;
}

export class UpdateGameSettingDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateGamePlaySettingDto)
  gameplay?: UpdateGamePlaySettingDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateControlSettingDto)
  controls?: UpdateControlSettingDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateGraphicsSettingDto)
  graphics?: UpdateGraphicsSettingDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateSoundSettingDto)
  sound?: UpdateSoundSettingDto;
}
