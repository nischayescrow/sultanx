import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import type { DataExportStatus } from '../types/settings.types';

/**
 * SET-14 data export request (Legal Rule 2): pending -> building (claimed by
 * the job) -> ready (file stored, Inbox row sent) or failed. One open
 * request per Captain; the ready file is deleted with its 90-day Inbox row.
 */
@Schema({ collection: 'data_exports', timestamps: false, versionKey: false })
export class DataExport {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['pending', 'building', 'ready', 'failed'],
    required: true,
  })
  status: DataExportStatus;

  /** true while pending/building; the partial unique index keeps one per user. */
  @Prop({ type: Boolean, default: undefined })
  open?: true;

  @Prop({ type: Date, required: true })
  requestedAt: Date;

  /** When the job claimed it; a stale claim is taken over. */
  @Prop({ type: Date, default: null })
  claimedAt: Date | null;

  @Prop({ type: Number, default: 0 })
  attempts: number;

  @Prop({ type: Date, default: null })
  readyAt: Date | null;

  /** null until the Inbox row is written (retried by the job). */
  @Prop({ type: Date, default: null })
  notifiedAt: Date | null;

  /** readyAt + 90 days; TTL deletes the row and its file. */
  @Prop({ type: Date, default: null })
  expiresAt: Date | null;

  /** gzip of the JSON file. */
  @Prop({ type: Buffer, default: null, select: false })
  file: Buffer | null;

  @Prop({ type: Number, default: null })
  bytes: number | null;

  @Prop({ type: String, default: null })
  error: string | null;
}

export type DataExportDocument = HydratedDocument<DataExport>;

export const DataExportSchema = SchemaFactory.createForClass(DataExport);

DataExportSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { open: true },
    name: 'userId_1_open_unique',
  },
);
DataExportSchema.index(
  { userId: 1, requestedAt: -1 },
  { name: 'userId_1_requestedAt_-1' },
);
DataExportSchema.index(
  { status: 1, requestedAt: 1 },
  { name: 'status_1_requestedAt_1' },
);
DataExportSchema.index(
  { expiresAt: 1 },
  { name: 'expiresAt_1_ttl', expireAfterSeconds: 0 },
);
