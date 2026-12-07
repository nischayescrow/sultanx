import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import type { Samples } from '@/modules/scoring/scoring.types';
import type { Observation, TelemetryEvent } from '../telemetry.zod';

/**
 * One accepted 20 Hz telemetry batch (contract `TelemetryBatch`, P1 T14).
 * Append-only; `{matchId, slot, seq}` is unique. Expires after 30 days
 * unless the match is held (`expireAt` cleared).
 */
@Schema({
  collection: 'match_telemetry',
  timestamps: false,
  versionKey: false,
})
export class MatchTelemetry {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Match', required: true })
  matchId: Types.ObjectId;

  @Prop({ type: Number, required: true })
  slot: number;

  @Prop({ type: Number, required: true })
  seq: number;

  @Prop({ type: String, required: true })
  ticketId: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Number, required: true })
  tickStart: number;

  @Prop({ type: Number, required: true })
  tickCount: number;

  @Prop({ type: String, default: null })
  prevHash: string | null;

  /** hex SHA-256 of the canonical batch (with `sig`); the next batch's `prev_hash`. */
  @Prop({ type: String, required: true })
  hash: string;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  samples: Samples;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  events: TelemetryEvent[];

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  observed: Observation[];

  @Prop({ type: SchemaTypes.Mixed, default: null })
  hud: { points_total: number; window_points?: number } | null;

  @Prop({ type: String, required: true })
  sig: string;

  @Prop({ type: Date, required: true })
  receivedAt: Date;

  /** TTL; null keeps the batch (held match). */
  @Prop({ type: Date, default: null })
  expireAt: Date | null;
}

export type MatchTelemetryDocument = HydratedDocument<MatchTelemetry>;

export const MatchTelemetrySchema =
  SchemaFactory.createForClass(MatchTelemetry);

MatchTelemetrySchema.index(
  { matchId: 1, slot: 1, seq: 1 },
  { unique: true, name: 'matchId_1_slot_1_seq_1_unique' },
);
MatchTelemetrySchema.index(
  { expireAt: 1 },
  { name: 'expireAt_1_ttl', expireAfterSeconds: 0 },
);
