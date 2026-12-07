import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { LEVEL_CAP, levelTargetFor } from '@/modules/playerlevel/level-curve';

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
 * One enum shared with the admin repo (M26a, 2026-10-22).
 * ADMIN can do everything. LIVE_OPS runs Lobby Config (Lobby_Config rule 8).
 * DESIGN owns scoring, reward, rank and economy config, which Lobby Config
 * may not change (Lobby_Config rule 2).
 * MARKETING, VIEWER and SUPPORT have no game permissions yet. LEAD (the Live
 * Ops manager) only approves the config changes that need sign-off (T35).
 * QA (ADM-47, M26d) gives RC / RG / items to test accounts only and has no
 * other game rights. Value 8: the admin staff-role migration remaps the old
 * admin values 5→6, 4→5, 3→4, so 8 never collides with it.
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

/** Every staff role; staff accounts are hidden from player-facing lists. */
export const STAFF_ROLES: readonly UserRole[] = [
  UserRole.ADMIN,
  UserRole.LIVE_OPS,
  UserRole.DESIGN,
  UserRole.MARKETING,
  UserRole.VIEWER,
  UserRole.LEAD,
  UserRole.SUPPORT,
  UserRole.QA,
];

export function isStaffRole(role: UserRole | null | undefined): boolean {
  return role != null && STAFF_ROLES.includes(role);
}

@Schema({
  timestamps: true,
})
export class User {
  @Prop({ type: String, trim: true, default: null })
  fid: string | null;

  @Prop({ type: String, trim: true, required: true, unique: true, index: true })
  playerId: string;

  /** Present only for staff users created via the admin website. */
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
   * Set while the account is banned or deactivated from DriftGameAdmin
   * (Users block, staff deactivate) and cleared on unblock. Separate from
   * `accStatus`, which suspensions and deletion also set: ending a
   * suspension never reactivates a banned account (M13).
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

  /** Royal Coins — gameplay/store soft currency (plate store T1–T5). */
  @Prop({ type: Number, default: 0, min: 0 })
  totalRc: number;

  /**
   * Royal Gold — premium currency (plate auctions, IAP). May be negative
   * after an RG pack refund (M18b, Ashish 2026-11-23): every RG spend is then
   * refused until the next pack fills the gap.
   */
  @Prop({ type: Number, default: 0 })
  totalRg: number;

  @Prop({ type: Number, default: 0 })
  totalXp: number;

  @Prop({ type: Number, default: 0 })
  totalDriftScore: number;

  @Prop({ type: Number, enum: PlayerRankNo, default: PlayerRankNo.SALIK })
  rank: PlayerRankNo;

  @Prop({ type: Number, default: 1, max: LEVEL_CAP })
  level: number;

  /** LXP of the next level (100 × N curve); the cap total at Level 50 (M08). */
  @Prop({ type: Number, default: levelTargetFor(1) })
  levelTarget: number;

  /** Level 50 reached: LXP stops, the bar shows 'Max level' (Level Rewards R8; M08). */
  @Prop({ type: Boolean, default: false })
  isMaxLevel: boolean;

  @Prop({ type: Number, default: 0 })
  tutorialProgress: number;

  /**
   * QA test account (Server & Backend #12, Customer Support #21; M26d). Set
   * only by an Admin (ADM-17b, route `admin/qa/test-accounts/:userId`, audit
   * row), refused on any account with a real purchase; the player can never
   * set it and it never comes from live-ops. Gifts (RC / RG / items) go to
   * these accounts only. Left out of leaderboards, crew score, analytics
   * readouts and season-end rewards; anti-cheat cases auto-close. BF9 "grant
   * all" also needs dev / staging.
   */
  @Prop({ type: Boolean, default: false })
  isTestAccount: boolean;

  /**
   * Finished matches in any mode, counted once per matchId at server settle.
   * Quits and disconnects do not count (Module_Plan M02 A1).
   */
  @Prop({ type: Number, default: 0, min: 0 })
  completedMatches: number;

  /**
   * Play store country (Player Profile #17; BF16, Maulik §83 #1): ISO
   * 3166-1 alpha-2 from Play Billing `BillingConfig.countryCode` (sent by the
   * client), then from the store's `regionCode` at a subscription purchase.
   * Never player-editable. Null until known.
   */
  @Prop({ type: String, default: null })
  storeCountry: string | null;

  /** Last counted matchIds: the idempotency guard for `completedMatches`. */
  @Prop({ type: [String], default: [], select: false })
  recentCompletedMatchIds?: string[];

  /**
   * M19: the last match counted in `completedMatches` by the server settle
   * (G01) and its outcome (`win` / `loss` / `draw`, null for modes without
   * one). The LOB-06 subscription card shows only after a win
   * (Subscriptions #11).
   */
  @Prop({ type: Object, default: null })
  lastMatch: { matchId: string; outcome: string | null; at: Date } | null;

  /** Set when the guest link prompt (APP-11) has been shown; it shows once. */
  @Prop({ type: Date, default: null })
  linkPromptDismissedAt: Date | null;

  /**
   * Lobby mode card (LC-R25–R28): the last mode the Captain picked with
   * SELECT; null = never picked. Read through `resolveSelectedMode`, which
   * answers Drift Duel when unset or switched off by Admin.
   */
  @Prop({ type: String, default: null })
  selectedMode: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);

/**
 * M26d · Test accounts are a handful of QA accounts: this partial index finds
 * them all (A/B exposure report) without a collection scan. Existing
 * databases get it from migration `m26dTestAccountIndex`.
 */
UserSchema.index(
  { isTestAccount: 1 },
  {
    name: 'isTestAccount_true',
    partialFilterExpression: { isTestAccount: true },
  },
);

/**
 * M21 · Username is unique, ignoring case (Authentication data model: a DB
 * constraint; the same check as rename / sign-up). Existing databases get it
 * from migration `m21UsernameUnique` after its duplicate check.
 */
UserSchema.index(
  { firstName: 1 },
  {
    name: 'firstName_unique_ci',
    unique: true,
    collation: { locale: 'en', strength: 2 },
    partialFilterExpression: { firstName: { $type: 'string' } },
  },
);
