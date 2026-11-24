import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { DevicePlatform } from '@/modules/user/schemas/user.schema';

/** Install attribution (Analytics › User Properties `ua_source`). */
export const UA_SOURCES = ['creator_x', 'meta', 'organic'] as const;
export type UaSource = (typeof UA_SOURCES)[number];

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
  @Prop({ type: String, enum: UA_SOURCES, default: null })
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
