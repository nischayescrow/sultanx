import { PartialType } from '@nestjs/mapped-types';
import {
  DriftTunningSettingDto,
  GamePlaySettingDto,
  GraphicsSettingDto,
  SoundSettingDto,
} from '@/modules/game-setting/dto/create-game-setting.dto';
import {
  IsBoolean,
  IsEnum,
  IsInt,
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
  DriftButtonSide,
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
  accelerationPaddle?: AccelerationPaddle;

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
  charLookSensitivity?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(10)
  @Max(100)
  charCameraSensitivity?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(GameControlType)
  gameControlType?: GameControlType;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateDriftTunningSettingDto)
  driftTunning?: UpdateDriftTunningSettingDto;

  @IsOptional()
  @IsEnum(DriftButtonSide)
  driftButtonSide?: DriftButtonSide;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  steeringSensitivity?: number;
}

export class UpdatePrivacySettingDto {
  @IsOptional()
  @IsBoolean()
  appearInViewerLists?: boolean;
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

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdatePrivacySettingDto)
  privacy?: UpdatePrivacySettingDto;
}

const data = {
  gameplay: {
    speedUnit: 0,
    showMinimap: 1,
    language: 'en',
  },
  controls: {
    accelerationPaddle: 1,
    transmission: 0,
    sensitivity: 75,
    charLookSensitivity: 75,
    charCameraSensitivity: 75,
    gameControlType: 0,
    driftTunning: {
      forwardGrip: 1,
      steeringGrip: 0.75,
      steeringAngle: 0.75,
      dynamicSteeringGrip: 0,
    },
  },
  graphics: {
    graphicsQuality: 2,
    resolution: 50,
    gameFPS: 2,
    textureResolution: 2,
    shadowResolution: 2,
    toneMap: 0,
    lut: 0,
    bloom: 0,
    vignet: 0,
    fps: 0,
  },
  sound: {
    master: 50,
    music: 50,
    sfx: 50,
    engine: 50,
  },
};
