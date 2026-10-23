import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { CreateGameSettingDto } from '../dto/create-game-setting.dto';

export enum SwitchStatus {
  OFF = 0,
  ON = 1,
}

export enum SpeedUnit {
  KMP = 0,
  MPH = 1,
}

export enum Language {
  ENGLISH = 'en',
  ARABIC = 'ar',
}

export enum AccelerationPaddle {
  STATIC = 0,
  PROGRRESSIVE = 1,
  DRAG_DOWN = 2,
}

export enum Transmission {
  AUTOMATIC = 0,
  MANUAL = 1,
}

/**
 * Steering scheme (Settings R2): "Tap buttons" / "Steering wheel". The FTU-03
 * pick becomes this default. Values follow the Unity input map (0 = RCC
 * TouchScreen, 1 = SteeringWheel); tilt (2, Gyro) is not a GDD scheme.
 */
export enum GameControlType {
  TAP_BUTTONS = 0,
  STEERING_WHEEL = 1,
}

export enum GameQuality {
  LOW = 0,
  MEDIUM = 1,
  HIGH = 2,
  ULTRA = 3,
}

export enum GameFPS {
  LOW = 0,
  MEDIUM = 1,
  HIGH = 2,
  ULTRA = 3,
}

export enum TextureResolution {
  LOW = 0,
  MEDIUM = 1,
  HIGH = 2,
  ULTRA = 3,
}

export enum ShadowResolution {
  LOW = 0,
  MEDIUM = 1,
  HIGH = 2,
  ULTRA = 3,
}

@Schema({
  _id: false,
})
export class GamePlay {
  @Prop({ type: Number, enum: SpeedUnit, default: SpeedUnit.KMP })
  speedUnit: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.ON })
  showMinimap: number;

  @Prop({ type: String, enum: Language, default: Language.ENGLISH })
  language: Language;
}

@Schema({
  _id: false,
})
export class DriftTunning {
  @Prop({ type: Number, min: 0, max: 1, default: 1 })
  forwardGrip: number;

  @Prop({ type: Number, min: 0, max: 1, default: 0.75 })
  steeringGrip: number;

  @Prop({ type: Number, min: 0, max: 1, default: 0.75 })
  steeringAngle: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.OFF })
  dynamicSteeringGrip: number;
}

@Schema({
  _id: false,
})
export class Graphics {
  @Prop({ type: Number, enum: GameQuality, default: GameQuality.HIGH })
  graphicsQuality: number;

  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  resolution: number;

  @Prop({ type: Number, enum: GameFPS, default: GameFPS.HIGH })
  gameFPS: number;

  @Prop({
    type: Number,
    enum: TextureResolution,
    default: TextureResolution.HIGH,
  })
  textureResolution: number;

  @Prop({
    type: Number,
    enum: ShadowResolution,
    default: ShadowResolution.HIGH,
  })
  shadowResolution: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.OFF })
  toneMap: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.OFF })
  lut: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.OFF })
  bloom: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.OFF })
  vignet: number;

  @Prop({ type: Number, enum: SwitchStatus, default: SwitchStatus.OFF })
  fps: number;
}

@Schema({
  _id: false,
})
export class Controls {
  @Prop({
    type: Number,
    enum: AccelerationPaddle,
    default: AccelerationPaddle.STATIC,
  })
  accelerationPaddle: number;

  @Prop({ type: Number, enum: Transmission, default: Transmission.AUTOMATIC })
  transmission: number;

  @Prop({ type: Number, min: 0, max: 100, default: 75 })
  sensitivity: number;

  @Prop({ type: Number, min: 10, max: 100, default: 75 })
  charLookSensitivity: number;

  @Prop({ type: Number, min: 10, max: 100, default: 75 })
  charCameraSensitivity: number;

  @Prop({
    type: Number,
    enum: GameControlType,
    default: GameControlType.TAP_BUTTONS,
  })
  gameControlType: number;

  @Prop({ type: DriftTunning })
  driftTunning: DriftTunning;
}

@Schema({
  _id: false,
})
export class Sound {
  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  master: number;

  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  music: number;

  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  sfx: number;

  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  engine: number;
}

@Schema({
  collection: 'gameSetting',
  timestamps: true,
})
export class GameSetting extends Document {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: GamePlay, required: true })
  gameplay: GamePlay;

  @Prop({ type: Controls })
  controls: Controls;

  @Prop({ type: Graphics })
  graphics: Graphics;

  @Prop({ type: Sound })
  sound: Sound;

  createdAt?: Date;
  updatedAt?: Date;
}

export type GameSettingDocument = HydratedDocument<GameSetting>;

export const GameSettingSchema = SchemaFactory.createForClass(GameSetting);

/** Explicit unique index (one settings doc per user). */
GameSettingSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);

export const DefaultGameSetting: CreateGameSettingDto = {
  gameplay: {
    speedUnit: 0,
    showMinimap: 1,
    language: Language.ENGLISH,
  },
  controls: {
    accelerationPaddle: 0,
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
