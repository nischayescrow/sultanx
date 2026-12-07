import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type PlateSource = 'plate_shop' | 'edition_drop' | 'crown_auction';

/**
 * The plate registry (Number Plate Economy #1, #6, #11; M20): one row per
 * owned plate ID (or numbered Edition copy). Unique, one owner forever,
 * account-bound. `plateNo` is the inventory asset id (`ownPlateNumbers`,
 * `car-configs.eqpPlateNumber`), issued from 1,000,000 up so it never meets a
 * catalog asset id. The shared default 4235 is never in here.
 */
@Schema({ collection: 'plates', timestamps: true })
export class Plate {
  @Prop({ type: Number, required: true })
  plateNo: number;

  /** `UAE:A:1212`. */
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: String, required: true })
  country: string;

  @Prop({ type: String, default: '' })
  code: string;

  @Prop({ type: String, required: true })
  number: string;

  /** "A 1212" or, for an Edition copy, "A 007 · #23/100". */
  @Prop({ type: String, required: true })
  display: string;

  @Prop({ type: String, required: true })
  segment: 'direct' | 'edition' | 'crown';

  /** Null after the owner's account was deleted (the plate stays retired). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  ownerId: Types.ObjectId | null;

  @Prop({ type: String, required: true })
  source: PlateSource;

  @Prop({ type: String, required: true })
  currency: 'RC' | 'RG';

  @Prop({ type: Number, required: true, min: 0 })
  price: number;

  /** Edition copy number (1-based); null for a unique plate. */
  @Prop({ type: Number, default: null })
  edition: number | null;

  @Prop({ type: Number, default: null })
  copies: number | null;

  @Prop({ type: String, default: null })
  dropId: string | null;

  /** The purchase's idempotency key (shop / Edition buys): a retry finds the plate. */
  @Prop({ type: String, default: null })
  orderKey: string | null;

  @Prop({ type: String, default: null })
  auctionId: string | null;

  @Prop({ type: Date, required: true })
  acquiredAt: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlateDocument = HydratedDocument<Plate>;
export const PlateSchema = SchemaFactory.createForClass(Plate);

PlateSchema.index({ plateNo: 1 }, { unique: true });
// One owner per plate ID; Edition copies are unique by their number.
PlateSchema.index({ key: 1, edition: 1 }, { unique: true });
// 1 copy per player per Edition plate (#27); a unique plate has one row anyway.
PlateSchema.index(
  { key: 1, ownerId: 1 },
  { unique: true, partialFilterExpression: { ownerId: { $type: 'objectId' } } },
);
PlateSchema.index({ ownerId: 1, orderKey: 1 });
PlateSchema.index({ segment: 1, country: 1, acquiredAt: -1 });
// Drop Day feed (round 2): the latest Edition buys of a drop.
PlateSchema.index({ dropId: 1, acquiredAt: -1 });

/** Admin segment placements (#21); absent = the default segment. */
@Schema({ collection: 'plate_segments', timestamps: true })
export class PlateSegmentRow {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: String, required: true })
  segment: 'direct' | 'edition' | 'crown';

  /** The Drop Day that sells it (Edition), else null. */
  @Prop({ type: String, default: null })
  dropId: string | null;

  @Prop({ type: String, default: null })
  setBy: string | null;
}

export const PlateSegmentSchema = SchemaFactory.createForClass(PlateSegmentRow);
PlateSegmentSchema.index({ key: 1 }, { unique: true });

/** One plate of a Drop Day (#24–#28). */
export class DropPlate {
  key: string;
  country: string;
  code: string;
  number: string;
  display: string;
  copies: number;
  ladder: { copies: number; price: number }[];
  featured: number;
  sold: number;
}

/** A Plate Drop Day (#23, #28): several Edition plates in one window. */
@Schema({ collection: 'plate_drops', timestamps: true })
export class PlateDrop {
  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  plates: DropPlate[];

  /** Live ops can pull a drop before it opens. */
  @Prop({ type: Boolean, default: false })
  cancelled: boolean;

  @Prop({ type: String, default: null })
  createdBy: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlateDropDocument = HydratedDocument<PlateDrop>;
export const PlateDropSchema = SchemaFactory.createForClass(PlateDrop);
PlateDropSchema.index({ startsAt: 1, endsAt: 1 });
PlateDropSchema.index({ 'plates.key': 1 });
