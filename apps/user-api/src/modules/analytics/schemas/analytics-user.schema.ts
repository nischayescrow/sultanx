import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { DevicePlatform } from '@/modules/user/schemas/user.schema';

/**
 * Install attribution (Analytics › User Properties `ua_source`, GDD
 * 2026-11-26): `creator_<code>` (one per creator) / meta / tiktok / snap /
 * google / organic. The paid channels and organic are fixed values.
 */
export const UA_CHANNELS = [
  'meta',
  'tiktok',
  'snap',
  'google',
  'organic',
] as const;
export type UaChannel = (typeof UA_CHANNELS)[number];
export type UaSource = UaChannel | `creator_${string}`;

/**
 * `creator_<code>` (Maulik §71.3): lower-case letters, digits and `_`, at
 * most 28 chars, so the value fits a GA4 user property (36 chars). Anything
 * else is not a creator source (the raw referrer maps to organic).
 */
export const CREATOR_SOURCE_RE = /^creator_[a-z0-9_]{1,28}$/;

/** Any valid `ua_source` value (DTO and config validation). */
export const UA_SOURCE_RE = new RegExp(
  `^(?:${UA_CHANNELS.join('|')}|${CREATOR_SOURCE_RE.source.slice(1, -1)})$`,
);

export function isUaSource(v: unknown): v is UaSource {
  return typeof v === 'string' && UA_SOURCE_RE.test(v);
}

/** Most instance IDs kept per Captain (one per install; the newest is used). */
export const ANALYTICS_MAX_INSTANCES = 5;

/**
 * One app install's GA4 instance ID (Firebase `app_instance_id`). It changes
 * on reinstall or cleared app data, so each install is its own row; the
 * platform picks the matching GA4 stream (Nischay Q8).
 */
@Schema({ _id: false })
export class AnalyticsInstance {
  @Prop({ type: String, required: true })
  appInstanceId: string;

  @Prop({ type: Number, enum: DevicePlatform, required: true })
  platform: DevicePlatform;

  /** Last time the client sent this ID (login / session start). */
  @Prop({ type: Date, required: true })
  seenAt: Date;
}

const AnalyticsInstanceSchema = SchemaFactory.createForClass(AnalyticsInstance);

/**
 * EV-039: one experiment this Captain was exposed to (once per experiment,
 * at its exposure point). Feeds the `ab_group` user property; removed with
 * the row on account deletion (A/B Compliance: erasure removes exposures).
 */
@Schema({ _id: false })
export class AnalyticsExposure {
  @Prop({ type: String, required: true })
  expId: string;

  @Prop({ type: String, required: true })
  variant: string;

  @Prop({ type: Date, required: true })
  at: Date;

  /**
   * BF16 (Maulik §84): first subscription purchase after the exposure (EX-013
   * buyers, the denominator of the store-country check).
   */
  @Prop({ type: Date, required: false, default: undefined })
  boughtAt?: Date;

  /**
   * BF16 (Maulik §84): analysis exclusion mark, e.g. `country_mismatch` (the
   * saved store country and Play's `regionCode` disagreed at purchase). The
   * arm itself never changes.
   */
  @Prop({ type: String, required: false, default: undefined })
  flag?: string;
}

const AnalyticsExposureSchema = SchemaFactory.createForClass(AnalyticsExposure);

/**
 * M25: per-Captain analytics identity. No PII: the GA4 instance ID is the
 * only device-side identifier kept (brief rule). Removed on account deletion.
 */
@Schema({ collection: 'analytics_users', timestamps: true })
export class AnalyticsUser {
  @Prop({ type: SchemaTypes.ObjectId, required: true, unique: true })
  userId: Types.ObjectId;

  /** Set once, at the first report after first open; later values are ignored. */
  @Prop({
    type: String,
    default: null,
    validate: {
      validator: (v: unknown) => v === null || isUaSource(v),
      message:
        'ua_source: creator_<code> / meta / tiktok / snap / google / organic',
    },
  })
  uaSource: UaSource | null;

  @Prop({ type: Date, default: null })
  uaSourceAt: Date | null;

  /** Newest first, at most ANALYTICS_MAX_INSTANCES. */
  @Prop({ type: [AnalyticsInstanceSchema], default: [] })
  instances: AnalyticsInstance[];

  /** Oldest first; one row per experiment (EV-039 once-rule). */
  @Prop({ type: [AnalyticsExposureSchema], default: [] })
  exposures: AnalyticsExposure[];
}

export type AnalyticsUserDocument = HydratedDocument<AnalyticsUser>;
export const AnalyticsUserSchema = SchemaFactory.createForClass(AnalyticsUser);
