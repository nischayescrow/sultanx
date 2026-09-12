/** Stored in Redis under `roomInvite:{id}` with TTL. */
export type RoomInviteRedisRecord = {
  id: string;
  room_id: string;
  mode_type: number;
  max_players: number;
  has_password: boolean;
  senderId: string;
  receiverId: string;
  createdAt: string;
};

/** Socket handler ack shape returned by room-invite socket flows. */
export type RoomInviteSocketResult = {
  ok: boolean;
  status?: number;
};
