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
  GameFPS,
  GameQuality,
  Language,
  ShadowResolution,
  SpeedUnit,
  SwitchStatus,
  TextureResolution,
  Transmission,
} from '../schemas/game-setting.schema';

export class GamePlaySettingDto {
  @IsNotEmpty()
  @IsEnum(SpeedUnit)
  speedUnit: SpeedUnit;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  showMinimap: SwitchStatus;

  @IsNotEmpty()
  @IsEnum(Language)
  language: Language;
}

export class DriftTunningSettingDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(1)
  forwardGrip: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(1)
  steeringGrip: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(1)
  steeringAngle: number;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  dynamicSteeringGrip: SwitchStatus;
}

export class ControlSettingDto {
  @IsNotEmpty()
  @IsEnum(AccelerationPaddle)
  accelerationPaddle: AccelerationPaddle;

  @IsNotEmpty()
  @IsEnum(Transmission)
  transmission: Transmission;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  sensitivity: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(10)
  @Max(100)
  charLookSensitivity: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(10)
  @Max(100)
  charCameraSensitivity: number;

  @IsNotEmpty()
  @IsEnum(GameControlType)
  gameControlType: GameControlType;

  @ValidateNested()
  @Type(() => DriftTunningSettingDto)
  driftTunning: DriftTunningSettingDto;
}

export class GraphicsSettingDto {
  @IsNotEmpty()
  @IsEnum(GameQuality)
  graphicsQuality: GameQuality;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  resolution: number;

  @IsNotEmpty()
  @IsEnum(GameFPS)
  gameFPS: GameFPS;

  @IsNotEmpty()
  @IsEnum(TextureResolution)
  textureResolution: TextureResolution;

  @IsNotEmpty()
  @IsEnum(ShadowResolution)
  shadowResolution: ShadowResolution;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  toneMap: SwitchStatus;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  lut: SwitchStatus;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  bloom: SwitchStatus;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  vignet: SwitchStatus;

  @IsNotEmpty()
  @IsEnum(SwitchStatus)
  fps: SwitchStatus;
}

export class SoundSettingDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  master: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  music: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  sfx: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(100)
  engine: number;

  /** Voice chat volume (Settings R1); the schema default is 85. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  voice?: number;
}

export class CreateGameSettingDto {
  @ValidateNested()
  @Type(() => GamePlaySettingDto)
  gameplay: GamePlaySettingDto;

  @ValidateNested()
  @Type(() => ControlSettingDto)
  controls: ControlSettingDto;

  @ValidateNested()
  @Type(() => GraphicsSettingDto)
  graphics: GraphicsSettingDto;

  @ValidateNested()
  @Type(() => SoundSettingDto)
  sound: SoundSettingDto;
}
