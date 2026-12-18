import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

/** What a reward grant pays for (MF5). */
export enum RewardGrantKind {
  /** Achievement tier: Player Title + `economy.ach_tier_rc` (Achievements R2). */
  ACHIEVEMENT_TIER = 'achievement_tier',
  /** `economy.rank_promotion_rc` per full-rank promotion per season (Rank Rewards R3). */
  RANK_PROMOTION = 'rank_promotion',
  /** Rank-up item, the first promotion ever to that rank only (Rank Rewards R1). */
  RANK_ITEM = 'rank_item',
  /** Season-end Drift Trail by highest rank reached (Rank Rewards R4). */
  SEASON_TRAIL = 'season_trail',
  /** Mission RC from `economy.mission_rc_table` (Mission Machine R14). */
  MISSION = 'mission',
  /** Player Level up: `economy.level_up_rc` + the level's item (Level Rewards R9; M08). */
  LEVEL_UP = 'level_up',
  /** Battle Pass tier reward, free or Premium track (Battle Pass S1; M23). */
  BATTLE_PASS = 'battle_pass',
  /** Live Events: login calendar day or event-mission item (Live Events; M24). */
  LIVE_EVENT = 'live_event',
  /** Admin / QA gift to a flagged test account (Currency #8; M26d, ADM-17b). */
  TEST_GIFT = 'test_gift',
}

export enum RewardGrantStatus {
  /** Row written, grants still running (a retry finishes them). */
  PENDING = 'pending',
  COMPLETE = 'complete',
}

export enum RewardGrantItemStatus {
  PENDING = 'pending',
  GRANTED = 'granted',
  /**
   * No catalog row for the item id yet (or only a currency/XP row, which is
   * never granted as an item; M08); granted by the M15 catalog backfill.
   */
  PENDING_CATALOG = 'pending_catalog',
  /** The player already owns this item; not granted again. */
  ALREADY_OWNED = 'already_owned',
}

@Schema({ _id: false })
export class RewardGrantRc {
  /** Base RC from config, before the Prosperity Index. */
  @Prop({ type: Number, required: true, min: 0 })
  base: number;

  @Prop({ type: Number, default: null })
  granted: number | null;

  @Prop({ type: Number, default: null })
  prosperityIndex: number | null;

  @Prop({ type: String, default: null })
  transactionId: string | null;
}

@Schema({ _id: false })
export class RewardGrantItem {
  /** Permanent GDD id, e.g. TTL-014, NFR-013, TRL-101. */
  @Prop({ type: String, required: true })
  itemCode: string;

  @Prop({
    type: String,
    enum: RewardGrantItemStatus,
    required: true,
    default: RewardGrantItemStatus.PENDING,
  })
  status: RewardGrantItemStatus;

  /** Catalog row the item resolved to (null until it exists). */
  @Prop({ type: String, enum: AssetType, default: null })
  assetType: AssetType | null;

  @Prop({ type: Number, default: null })
  assetId: number | null;
}

/**
 * One reward payout (MF5): the RC through the ledger and/or one item through
 * inventory. `grantKey` is unique, so each (player, reason) pays once: the
 * same key is the ledger idempotency key and the row id is the inventory
 * audit id, so a retry never pays twice.
 */
@Schema({ collection: 'reward_grants', timestamps: true, minimize: false })
export class RewardGrant {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: RewardGrantKind, required: true })
  kind: RewardGrantKind;

  @Prop({ type: String, required: true })
  grantKey: string;

  @Prop({
    type: String,
    enum: RewardGrantStatus,
    required: true,
    default: RewardGrantStatus.PENDING,
  })
  status: RewardGrantStatus;

  @Prop({ type: RewardGrantRc, default: null })
  rc: RewardGrantRc | null;

  @Prop({ type: RewardGrantItem, default: null })
  item: RewardGrantItem | null;

  /** Reason details: achievement id + tier, season + rank, mission id … */
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  meta: Record<string, unknown>;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RewardGrantDocument = HydratedDocument<RewardGrant>;
export const RewardGrantSchema = SchemaFactory.createForClass(RewardGrant);

// Index names match migration 20261024…-mf5RewardConfig.
RewardGrantSchema.index(
  { grantKey: 1 },
  { unique: true, name: 'grantKey_1_unique' },
);
RewardGrantSchema.index({ userId: 1, kind: 1 }, { name: 'userId_1_kind_1' });
RewardGrantSchema.index(
  { 'item.status': 1, 'item.itemCode': 1 },
  { name: 'item.status_1_item.itemCode_1' },
);
// BF71 (migration 20261217120000-bf71LevelItemHandOver): level rows waiting
// for their item, and hand-overs that did not finish.
RewardGrantSchema.index(
  { 'meta.level': 1, _id: 1 },
  {
    name: 'waiting_level_items',
    partialFilterExpression: {
      kind: RewardGrantKind.LEVEL_UP,
      'item.status': RewardGrantItemStatus.PENDING_CATALOG,
    },
  },
);
RewardGrantSchema.index(
  { 'meta.handOver.at': 1 },
  {
    name: 'unfinished_hand_overs',
    partialFilterExpression: { 'meta.handOver.done': false },
  },
);

/**
 * One season-end trail run per season (Rank Rewards R4). `status` = running
 * while players are granted, done once every eligible player has a row.
 */
@Schema({ collection: 'reward_season_runs', timestamps: true })
export class RewardSeasonRun {
  @Prop({ type: Number, required: true })
  seasonId: number;

  @Prop({ type: String, enum: ['running', 'done'], required: true })
  status: 'running' | 'done';

  /** Eligible players seen (highest rank Saqr or above). */
  @Prop({ type: Number, default: 0 })
  eligible: number;

  /** Trails granted into inventory this run (not counting replays). */
  @Prop({ type: Number, default: 0 })
  granted: number;

  /** Trails recorded for the M15 catalog backfill (no catalog row yet). */
  @Prop({ type: Number, default: 0 })
  pendingCatalog: number;

  @Prop({ type: Date, default: null })
  finishedAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RewardSeasonRunDocument = HydratedDocument<RewardSeasonRun>;
export const RewardSeasonRunSchema =
  SchemaFactory.createForClass(RewardSeasonRun);

RewardSeasonRunSchema.index(
  { seasonId: 1 },
  { unique: true, name: 'seasonId_1_unique' },
);
