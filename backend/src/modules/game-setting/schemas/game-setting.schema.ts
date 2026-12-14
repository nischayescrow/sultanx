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

  /** SET-05 steering sensitivity 1-10 (input feel only, never scoring); Settings Defaults: 5. */
  @Prop({ type: Number, min: 1, max: 10, default: 5 })
  steeringSensitivity: number | null;
}

@Schema({
  _id: false,
})
export class Sound {
  @Prop({ type: Number, min: 0, max: 100, default: 100 })
  master: number;

  @Prop({ type: Number, min: 0, max: 100, default: 75 })
  music: number;

  @Prop({ type: Number, min: 0, max: 100, default: 90 })
  sfx: number;

  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  engine: number;

  /** Voice chat volume (Settings R1). */
  @Prop({ type: Number, min: 0, max: 100, default: 85 })
  voice: number;
}

@Schema({
  _id: false,
})
export class Privacy {
  /**
   * SET-12 'Appear in profile viewer lists'. null = never set, so the
   * `account_privacy.viewer_list_default` config applies (OI-020).
   */
  @Prop({ type: Boolean, default: null })
  appearInViewerLists: boolean | null;
}

/** BF44 SET-06: one HUD item's spot, size and fade (validated by the settings DTO). */
@Schema({
  _id: false,
})
export class HudLayoutItem {
  @Prop({ type: String, required: true })
  id: string;

  /** Nearest corner: TL / TR / BL / BR. */
  @Prop({ type: String, required: true })
  anchor: string;

  /** Centre offset from the anchor corner, 1920×1080 reference px. */
  @Prop({ type: Number, required: true })
  x: number;

  @Prop({ type: Number, required: true })
  y: number;

  @Prop({ type: Number, required: true })
  scale: number;

  @Prop({ type: Number, required: true })
  opacity: number;
}

/** BF54 SET-06: one mode's layout (MIRROR on/off + its items as shown). */
@Schema({
  _id: false,
})
export class HudModeLayout {
  @Prop({ type: Boolean, default: false })
  mirror: boolean;

  @Prop({ type: [HudLayoutItem], default: [] })
  items: HudLayoutItem[];
}

/**
 * BF54: the 6 mode keys (Settings › HUD Layout › LAYOUT PER MODE). A mode not
 * set = its default layout.
 */
@Schema({
  _id: false,
})
export class HudLayoutModes {
  @Prop({ type: HudModeLayout })
  duel?: HudModeLayout;

  @Prop({ type: HudModeLayout })
  elimination?: HudModeLayout;

  @Prop({ type: HudModeLayout })
  driftClub?: HudModeLayout;

  @Prop({ type: HudModeLayout })
  training?: HudModeLayout;

  @Prop({ type: HudModeLayout })
  royalChase?: HudModeLayout;

  @Prop({ type: HudModeLayout })
  dhc?: HudModeLayout;
}

/**
 * SET-06 HUD layout (Settings › HUD Layout › Saved data). Missing = the
 * designed default of every mode.
 * - Version 2 (BF54, GDD 2026-12-12 (b)): one layout per mode in `modes`.
 * - Version 1 (BF44): one layout for every mode in `items`; read as version 2
 *   (copied to every mode) and rewritten by migration
 *   20261212140000-bf54HudLayoutV2.
 * It replaced the old SET-05 drift button side (migration
 * 20261209120000-bf44HudLayout).
 */
@Schema({
  _id: false,
})
export class HudLayout {
  @Prop({ type: Number, required: true })
  version: number;

  /** When the Captain saved it on the device; the newest copy wins. */
  @Prop({ type: Date, required: true })
  updatedAt: Date;

  /** Version 1 only. */
  @Prop({ type: [HudLayoutItem], default: undefined })
  items?: HudLayoutItem[];

  /** Version 2. */
  @Prop({ type: HudLayoutModes })
  modes?: HudLayoutModes;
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

  @Prop({ type: Privacy })
  privacy?: Privacy;

  @Prop({ type: HudLayout, default: null })
  hudLayout?: HudLayout | null;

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
  // Settings Defaults sheet: Master 100 %, Music 75 %, SFX 90 % (Voice 85 %
  // comes from the schema default).
  sound: {
    master: 100,
    music: 75,
    sfx: 90,
    engine: 50,
  },
};
