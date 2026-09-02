import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum UserAccStatus {
  BLOCKED = 0,
  ACTIVE = 1,
}

export enum UserLiveStatus {
  OFFLINE = 0,
  ONLINE = 1,
  IN_GAME = 2,
  IN_PRIVATE_ROOM = 3,
}

export enum PlayerRankNo {
  SALIK = 6,
  SAQR = 5,
  FURSAN = 4,
  AMEER = 3,
  MALIK = 2,
  SULTAN_X = 1,
}

export enum DevicePlatform {
  ANDROID = 0,
  IOS = 1,
}

/** Sparse: set only for admin accounts. Players omit this field. */
export enum UserRole {
  ADMIN = 1,
}

@Schema({
  timestamps: true,
})
export class User {
  @Prop({ type: String, trim: true, default: null })
  fcmToken: string;

  @Prop({ type: String, trim: true, required: true, unique: true, index: true })
  playerId: string;

  /** Present only for admin users created via the admin website. */
  @Prop({
    type: Number,
    enum: UserRole,
    required: false,
    default: undefined,
    index: true,
  })
  role?: UserRole;

  @Prop({ type: String, default: null, index: true, trim: true })
  firstName: string;

  @Prop({ type: String, default: null, trim: true })
  lastName: string;

  @Prop({ type: String, default: null })
  picture: string;

  @Prop({ type: Number, default: 0 })
  avatarId: number;

  @Prop({ type: Number, enum: UserLiveStatus, default: UserLiveStatus.OFFLINE })
  liveStatus: UserLiveStatus;

  @Prop({
    type: Number,
    enum: UserAccStatus,
    index: true,
    default: UserAccStatus.ACTIVE,
  })
  accStatus: UserAccStatus;

  @Prop({
    type: Number,
    enum: DevicePlatform,
    default: null,
  })
  primaryPlatform: DevicePlatform | null;

  @Prop({ type: Number, default: 0 })
  totalCoins: number;

  @Prop({ type: Number, default: 0 })
  totalTickets: number;

  @Prop({ type: Number, default: 0 })
  totalRc: number;

  @Prop({ type: Number, default: 0 })
  totalRg: number;

  @Prop({ type: Number, default: 0 })
  totalXp: number;

  @Prop({ type: Number, default: 0 })
  totalDriftScore: number;

  @Prop({ type: Number, enum: PlayerRankNo, default: PlayerRankNo.SALIK })
  rank: PlayerRankNo;

  @Prop({ type: Number, default: 1, max: 50 })
  level: number;

  @Prop({ type: Number, default: process.env.LEVEL_BASE_XP ?? 300 })
  levelTarget: number;

  @Prop({ type: Number, default: 0 })
  tutorialProgress: number;

  /** Battle Pass XP earned from missions (until full BP module exists). */
  @Prop({ type: Number, default: 0 })
  battlePassXp: number;

  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
