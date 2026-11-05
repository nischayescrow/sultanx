import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import {
  INVITE_STATES,
  ROOM_CLOSE_REASONS,
  ROOM_MODES,
  ROOM_STATES,
  ROOM_VISIBILITIES,
  type InviteState,
  type RoomCloseReason,
  type RoomMode,
  type RoomState,
  type RoomVisibility,
} from '../types/custom-room.types';

/** A player in the room, in join order (the Host role passes to the longest-joined, R23). */
@Schema({ _id: false, versionKey: false })
export class RoomMember {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Date, required: true })
  joinedAt: Date;

  /** Last call from this player (lobby poll or action); a silent lobby player is dropped. */
  @Prop({ type: Date, required: true })
  seenAt: Date;
}

/**
 * Replay #6–10 (G08): a friend of a player watching the room's match as a
 * non-playing member of the same Fusion session; own slots (≤ 5), no ticket.
 */
@Schema({ _id: false, versionKey: false })
export class RoomSpectator {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Date, required: true })
  joinedAt: Date;

  /** Last room read while watching; a silent spectator is dropped. */
  @Prop({ type: Date, required: true })
  seenAt: Date;
}

/** R19–R21: an invite from the Host; state shown on ROOM-07, card on ROOM-05. */
@Schema({ _id: false, versionKey: false })
export class RoomInvite {
  @Prop({ type: String, required: true })
  id: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: INVITE_STATES, required: true })
  state: InviteState;

  @Prop({ type: Date, required: true })
  sentAt: Date;

  /** 2 min after sending; ended early when the room fills or starts (R21). */
  @Prop({ type: Date, required: true })
  expiresAt: Date;
}

/** Drift Club R16: a host-started Micro Challenge in a private room (no RC). */
@Schema({ _id: false, versionKey: false })
export class RoomClubChallenge {
  @Prop({ type: String, required: true })
  challengeId: string;

  /** Drift Club #16: Start sends the 10 s invite first (absent before MF9). */
  @Prop({ type: Date, default: null })
  inviteAt?: Date | null;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  @Prop({ type: Date, required: true })
  nextAt: Date;
}

/**
 * A Custom Room (G05, Room System R2/R4–R26). Zero progression: its matches
 * are tickets with `room_kind: custom` (`progression: false`).
 */
@Schema({ collection: 'custom_rooms', timestamps: true })
export class CustomRoom {
  /** 4-digit Room ID, 1000–9999 (R7); kept after close for history. */
  @Prop({ type: String, required: true })
  code: string;

  /**
   * `code` while the room is active, unset on close: the unique partial
   * index keeps a Room ID unique per active room and frees it after (R7).
   */
  @Prop({ type: String })
  activeCode?: string;

  @Prop({ type: String, enum: ROOM_MODES, required: true })
  mode: RoomMode;

  @Prop({ type: String, enum: ROOM_VISIBILITIES, required: true })
  visibility: RoomVisibility;

  /** R8: private only, 4–8 characters; shown to the Host (ROOM-06). */
  @Prop({ type: String, default: null })
  password: string | null;

  /** R9: locked by mode; Drift Club from Lobby Config. */
  @Prop({ type: Number, required: true })
  capacity: number;

  @Prop({ type: String, enum: ROOM_STATES, required: true })
  state: RoomState;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  hostId: Types.ObjectId | null;

  @Prop({ type: [RoomMember], default: [] })
  members: RoomMember[];

  /**
   * User ids of `members` while active: a unique (partial) multikey index
   * keeps each Captain in one room at a time (R11).
   */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  activeMembers: Types.ObjectId[];

  /**
   * Replay #6–10: spectators of the running match (G08). Cleared when the
   * room goes back to its lobby or closes. Absent on rooms made before G08.
   */
  @Prop({ type: [RoomSpectator], default: [] })
  spectators?: RoomSpectator[];

  /** R23: former Hosts who stepped out cannot come back. */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  leftHosts: Types.ObjectId[];

  /** Removed by the Host: cannot join this room again (user decision 2026-10-29). */
  @Prop({ type: [SchemaTypes.ObjectId], default: [] })
  kicked: Types.ObjectId[];

  @Prop({ type: [RoomInvite], default: [] })
  invites: RoomInvite[];

  // R18 wrong-password tries live in Redis (`custom-room:pw:*`), counted atomically.

  /** Countdown end after Start (R22). */
  @Prop({ type: Date, default: null })
  startsAt: Date | null;

  /** Photon session of the current match (fresh per Start). */
  @Prop({ type: String, default: null })
  fusionSession: string | null;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  matchId: Types.ObjectId | null;

  /** Matches started in this room (LC-R6: 'first match has not started'). */
  @Prop({ type: Number, default: 0 })
  matches: number;

  /** Timed modes: the room closes 5 min after it emptied (R25). */
  @Prop({ type: Date, default: null })
  emptySince: Date | null;

  @Prop({ type: RoomClubChallenge, default: null })
  clubChallenge: RoomClubChallenge | null;

  /**
   * Drift Club #59: the room closes for everyone at this time, pinned at the
   * Host's Start (`lobby.club.room_min`); null in the lobby and in timed modes.
   */
  @Prop({ type: Date, default: null })
  clubEndsAt: Date | null;

  @Prop({ type: String, enum: ROOM_CLOSE_REASONS, default: null })
  closedReason: RoomCloseReason | null;

  @Prop({ type: Date, default: null })
  closedAt: Date | null;

  /** Compare-and-set counter. */
  @Prop({ type: Number, required: true, default: 0 })
  rev: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CustomRoomDocument = HydratedDocument<CustomRoom>;
export const CustomRoomSchema = SchemaFactory.createForClass(CustomRoom);

CustomRoomSchema.index(
  { activeCode: 1 },
  {
    name: 'activeCode_1_unique',
    unique: true,
    partialFilterExpression: { activeCode: { $type: 'string' } },
  },
);
CustomRoomSchema.index(
  { activeMembers: 1 },
  {
    name: 'activeMembers_1_unique',
    unique: true,
    partialFilterExpression: { 'activeMembers.0': { $exists: true } },
  },
);
CustomRoomSchema.index(
  { mode: 1, state: 1, createdAt: -1 },
  { name: 'mode_1_state_1_createdAt_-1' },
);
CustomRoomSchema.index(
  { 'spectators.userId': 1 },
  {
    name: 'spectators_userId_1',
    partialFilterExpression: { 'spectators.0': { $exists: true } },
  },
);
CustomRoomSchema.index(
  { 'invites.id': 1 },
  {
    name: 'invites_id_1',
    partialFilterExpression: { 'invites.0': { $exists: true } },
  },
);
