import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ClubSlot,
  ClubSlotDocument,
  ClubSlotResult,
  ClubSlotRow,
} from '../schemas/club-slot.schema';

export type ClubSlotDecision = Pick<
  ClubSlot,
  | 'room'
  | 'slot'
  | 'roomKind'
  | 'kind'
  | 'challengeId'
  | 'car'
  | 'carIndex'
  | 'startsAt'
  | 'endsAt'
  | 'humans'
>;

@Injectable()
export class ClubSlotRepository {
  constructor(
    @InjectModel(ClubSlot.name)
    private readonly model: Model<ClubSlotDocument>,
  ) {}

  find(room: string, slot: number): Promise<ClubSlotRow | null> {
    return this.model.findOne({ room, slot }).lean<ClubSlotRow>();
  }

  /** Stores the slot's kind once; the first decision wins (returns the stored row). */
  async decide(d: ClubSlotDecision): Promise<ClubSlotRow> {
    try {
      const row = await this.model
        .findOneAndUpdate(
          { room: d.room, slot: d.slot },
          {
            $setOnInsert: {
              ...d,
              state: 'decided',
              paid: false,
              entrants: [],
              results: [],
              settledAt: null,
            },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean<ClubSlotRow>();
      return row;
    } catch (err) {
      // Parallel upsert on the unique index: the other one stored it.
      if ((err as { code?: number })?.code !== 11000) throw err;
      return (await this.find(d.room, d.slot))!;
    }
  }

  /** `decided → settled | cancelled` once; null when another call already did. */
  close(
    room: string,
    slot: number,
    fields: {
      state: 'settled' | 'cancelled';
      humans: number;
      paid: boolean;
      entrants: string[];
      results: ClubSlotResult[];
      settledAt: Date;
    },
  ): Promise<ClubSlotRow | null> {
    return this.model
      .findOneAndUpdate(
        { room, slot, state: 'decided' },
        { $set: fields },
        { returnDocument: 'after' },
      )
      .lean<ClubSlotRow>();
  }

  /** Settled challenges of a room this Captain took part in, ending in [from, to] (PST-12). */
  playedIn(
    room: string,
    userId: string,
    from: Date,
    to: Date,
  ): Promise<ClubSlotRow[]> {
    return this.model
      .find({
        room,
        kind: 'challenge',
        state: 'settled',
        entrants: userId,
        endsAt: { $gte: from, $lte: to },
      })
      .sort({ slot: 1 })
      .lean<ClubSlotRow[]>();
  }
}
