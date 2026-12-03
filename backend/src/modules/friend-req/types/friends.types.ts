import type { BlankArtView } from '../../config/keys/starter.schema';

/**
 * M10 Friends suite read models (SOC-09, SET-13). Every list row uses the same
 * mini-profile: Friend System R3 / R13 / R18 (Username, avatar, rank badge,
 * Player Level) plus the frames and Crew Tag the boards draw.
 */
export type FriendCard = {
  /** 10-digit Player ID. */
  player_id: string;
  username: string;
  /** Equipped photo / photo frame / name frame asset ids; -1 = none (BF10; 0 is a real item). */
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
  /**
   * BF11: the default blank image (admin config `starter`) a -1 photo / photo
   * frame shows: art keys, not items (Garage System › Starter Loadout).
   */
  blank_art: BlankArtView;
  level: number;
  rank: { rank_id: number; name: string; sub_tier: number };
  crew_tag: string | null;
  /** Crew #7 (Ashish 2026-12-03): the crew's equipped emblem id, drawn beside the tag; null without a crew. */
  crew_emblem_id?: number | null;
  /**
   * Friend #36 / Profile #19 (M21): the name left in the last 7 days, for the
   * "<old> is now <new>" line and the ↺; null otherwise (no push).
   */
  renamed: { previous: string; at: string } | null;
};

/** What the Add friend button shows for this player (R10, SOC-09f/h). */
export type FriendRelation =
  | 'none'
  | 'friends'
  /** You sent a request (also after a silent reject, until it expires). */
  | 'pending_out'
  /** They sent you a request: Accept / Reject. */
  | 'pending_in'
  /** You blocked them (unblock in SET-13). */
  | 'blocked';

/** SOC-09a row: online first, then offline, A–Z (R14). */
export type FriendEntry = FriendCard & {
  online: boolean;
  /** `UserLiveStatus` (0 offline · 1 online · 2 in game · 3 private room · 4 room). */
  live_status: number;
};

export type FriendListView = {
  friends: FriendEntry[];
  count: number;
  cap: number;
  online_count: number;
  /** Requests tab badge (R7). */
  incoming_count: number;
};

/** SOC-09d row. */
export type FriendRequestEntry = {
  request_id: string;
  player: FriendCard;
  /** ISO-8601 UTC. */
  created_at: string;
  /** ISO-8601 UTC; "expires in N days". */
  expires_at: string;
};

export type FriendRequestsView = {
  incoming: FriendRequestEntry[];
  outgoing: FriendRequestEntry[];
  incoming_cap: number;
  outgoing_cap: number;
};

/** SOC-09f row (R16–R20); no time shown (R18, MF9): order is newest first. */
export type RecentPlayerEntry = {
  player: FriendCard;
  /** Mode of that match; null for older rows. */
  mode: { code: string | null; name: string } | null;
  relation: FriendRelation;
};

/** SOC-09h: one exact match (R1–R4). No online status. */
export type FriendSearchResult = {
  player: FriendCard;
  relation: FriendRelation;
};

/** `POST /friends/requests` outcome. */
export type FriendSendResult = {
  /** `friends` when they had already sent you one (R9 mutual requests). */
  status: 'pending' | 'friends';
  request_id: string;
  player_id: string;
};
