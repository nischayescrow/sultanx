import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ClubSlot,
  ClubSlotDocument,
  ClubSlotResult,
  ClubSlotRow,
} from '../schemas/club-slot.schema';

/** One Drift Club room: its Fusion session name and its clock's epoch. */
export type ClubRoomKey = Pick<ClubSlot, 'room' | 'epoch'>;

export type ClubSlotDecision = Pick<
  ClubSlot,
  | 'room'
  | 'epoch'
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

  find(key: ClubRoomKey, slot: number): Promise<ClubSlotRow | null> {
    return this.model
      .findOne({ room: key.room, epoch: key.epoch, slot })
      .lean<ClubSlotRow>();
  }

  /** Stores the slot's kind once; the first decision wins (returns the stored row). */
  async decide(d: ClubSlotDecision): Promise<ClubSlotRow> {
    try {
      const row = await this.model
        .findOneAndUpdate(
          { room: d.room, epoch: d.epoch, slot: d.slot },
          {
            $setOnInsert: {
              ...d,
              state: 'decided',
              paid: false,
              entrants: [],
              accepted: [],
              withdrawn: [],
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
      return (await this.find(d, d.slot))!;
    }
  }

  /** `decided → settled | cancelled` once; null when another call already did. */
  close(
    key: ClubRoomKey,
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
        { room: key.room, epoch: key.epoch, slot, state: 'decided' },
        { $set: fields },
        { returnDocument: 'after' },
      )
      .lean<ClubSlotRow>();
  }

  /** Drift Club #15: an ACCEPT on an undecided-result challenge (idempotent). */
  accept(
    key: ClubRoomKey,
    slot: number,
    userId: string,
  ): Promise<ClubSlotRow | null> {
    return this.model
      .findOneAndUpdate(
        {
          room: key.room,
          epoch: key.epoch,
          slot,
          kind: 'challenge',
          state: 'decided',
        },
        { $addToSet: { accepted: userId } },
        { returnDocument: 'after' },
      )
      .lean<ClubSlotRow>();
  }

  /** Drift Club #32: an accepted Captain left the car, so left the challenge. */
  withdraw(
    key: ClubRoomKey,
    slot: number,
    userId: string,
  ): Promise<ClubSlotRow | null> {
    return this.model
      .findOneAndUpdate(
        {
          room: key.room,
          epoch: key.epoch,
          slot,
          state: 'decided',
          accepted: userId,
        },
        { $addToSet: { withdrawn: userId } },
        { returnDocument: 'after' },
      )
      .lean<ClubSlotRow>();
  }

  /** Settled challenges of a room this Captain took part in, ending in [from, to] (PST-12). */
  playedIn(
    key: ClubRoomKey,
    userId: string,
    from: Date,
    to: Date,
  ): Promise<ClubSlotRow[]> {
    return this.model
      .find({
        room: key.room,
        epoch: key.epoch,
        kind: 'challenge',
        state: 'settled',
        entrants: userId,
        endsAt: { $gte: from, $lte: to },
      })
      .sort({ slot: 1 })
      .lean<ClubSlotRow[]>();
  }
}
