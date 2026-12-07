import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum UserAccStatus {
  BLOCKED = 0,
  ACTIVE = 1,
}

export enum UserLiveStatus {
  OFFLINE = 0,
  ONLINE = 1,
  IN_GAME = 2,
  IN_PRIVATE_ROOM = 3,
  IN_ROOM = 4,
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

/**
 * Sparse: set only for staff accounts. Players omit this field.
 * Shared with DriftGame (same `users.role` field): values 1–3 are DriftGame's
 * and must not change; 4–8 are admin-panel roles DriftGame must also accept.
 * QA = 8 (M26d, ADM-47): gives RC / RG / items to test accounts only. 8 is
 * neither a source nor a target of the role migration (5→6, 4→5, 3→4).
 */
export enum UserRole {
  ADMIN = 1,
  LIVE_OPS = 2,
  DESIGN = 3,
  MARKETING = 4,
  VIEWER = 5,
  LEAD = 6,
  SUPPORT = 7,
  QA = 8,
}

export const STAFF_ROLES = [
  UserRole.ADMIN,
  UserRole.LIVE_OPS,
  UserRole.DESIGN,
  UserRole.MARKETING,
  UserRole.VIEWER,
  UserRole.LEAD,
  UserRole.SUPPORT,
  UserRole.QA,
] as const;

/** Role name as written to DriftGame's `admin_audit_log.role`. */
export const roleName = (role?: UserRole | null): string =>
  role != null && UserRole[role] ? UserRole[role] : 'UNKNOWN';

export const isStaffRole = (role?: UserRole | null) =>
  role != null && (STAFF_ROLES as readonly number[]).includes(role);

@Schema({
  timestamps: true,
})
export class User {
  @Prop({ type: String, trim: true, default: null })
  fid: string | null;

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

  @Prop({ type: Number, enum: UserLiveStatus, default: UserLiveStatus.OFFLINE })
  liveStatus: UserLiveStatus;

  @Prop({
    type: Number,
    enum: UserAccStatus,
    index: true,
    default: UserAccStatus.ACTIVE,
  })
  accStatus: UserAccStatus;

  /**
   * When an admin blocked the account (Users block, staff deactivate);
   * cleared on unblock. Mirrors DriftGame (M13): `accStatus` is also set by
   * suspensions and deletion, and ending a suspension never reactivates an
   * account with `bannedAt`.
   */
  @Prop({ type: Date, default: null })
  bannedAt?: Date | null;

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

  @Prop({ type: Number, default: process.env.LEVEL_BASE_XP! ?? 300 })
  levelTarget: number;

  @Prop({ type: Number, default: 0 })
  tutorialProgress: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);

/** Same as DriftGame (M21 `m21UsernameUnique`): one Username per account, ignoring case. */
export const USERNAME_COLLATION = { locale: 'en', strength: 2 };
UserSchema.index(
  { firstName: 1 },
  {
    name: 'firstName_unique_ci',
    unique: true,
    collation: USERNAME_COLLATION,
    partialFilterExpression: { firstName: { $type: 'string' } },
  },
);
