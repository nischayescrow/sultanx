import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum UserAccStatus {
  BLOCKED = 0,
  ACTIVE = 1,
  DELETED = 2,
}

export enum UserLiveStatus {
  OFFLINE = 0,
  ONLINE = 1,
  IN_GAME = 2,
  IN_PRIVATE_ROOM = 3,
}

export enum AuthType {
  GOOGLE = 0,
  FACEBOOK = 1,
  EMAIL = 2,
  GUEST = 3,
}

export enum PlayerRankName {
  SALIK = 6,
  SAQR = 5,
  FURSAN = 4,
  AMEER = 3,
  MALIK = 2,
  SULTAN_X = 1,
}

@Schema({
  timestamps: true,
})
export class User {
  @Prop({ type: Number, enum: AuthType, default: null })
  auth_type: number;

  @Prop({ type: String, required: true, unique: true, index: true, trim: true })
  auth_id: string;

  @Prop({ type: String, trim: true, default: null })
  password: string;

  @Prop({ type: String, trim: true, default: null })
  fcmToken: string;

  @Prop({ type: Boolean, default: false })
  auth_id_verified: boolean;

  @Prop({ type: String, default: null, index: true, trim: true })
  first_name: string;

  @Prop({ type: String, default: null, trim: true })
  last_name: string;

  @Prop({ type: String, default: null })
  picture: string;

  @Prop({ type: Number, default: 0 })
  avatar_id: number;

  @Prop({ type: Number, enum: UserLiveStatus, default: UserLiveStatus.OFFLINE })
  live_status: number;

  @Prop({
    type: Number,
    enum: UserAccStatus,
    index: true,
    default: UserAccStatus.BLOCKED,
  })
  acc_status: number;

  @Prop({ type: Number, default: 0 })
  totalCoins: number;

  @Prop({ type: Number, default: 0 })
  totalTickets: number;

  @Prop({ type: Number, default: 0 })
  totalXp: number;

  @Prop({ type: Number, default: 0 })
  totalDriftScore: number;

  @Prop({ type: Number, enum: PlayerRankName, default: PlayerRankName.SALIK })
  rank: PlayerRankName;

  @Prop({ type: Number, default: 1, max: 50 })
  level: number;

  @Prop({ type: Number, default: process.env.LEVEL_BASE_XP! ?? 300 })
  level_target: number;

  @Prop({ type: Number, default: 0 })
  tutorial_progress: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
