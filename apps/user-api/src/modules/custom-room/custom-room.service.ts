import {
  ConflictException,
  ForbiddenException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { nanoid } from 'nanoid';
import { Types } from 'mongoose';
import { ulid } from '@/common/ids/ulid';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { ModeGateService } from '@/modules/config/mode-gate.service';
import { pickText } from '@/modules/config/keys/localized-text';
import { FriendCardService } from '@/modules/friend-req/friend-card.service';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { GamemodeService } from '@/modules/gamemode/gamemode.service';
import type { TicketRequestDto } from '@/modules/match/dto/ticket-request.dto';
import { MatchService } from '@/modules/match/match.service';
import {
  clubChallengeAllowed,
  clubClosedToJoin,
  clubHostInviteAt,
  clubRoomEndsAt,
} from '@/modules/match/club-room-time';
import { MatchRepository } from '@/modules/match/repositories/match.repository';
import { MatchStatus } from '@/modules/match/types/match.types';
import { PlayerBlockService } from '@/modules/player-block/player-block.service';
import { RecentPlayerService } from '@/modules/recent-player/recent-player.service';
import { RedisService } from '@/modules/redis/redis.service';
import { SocketService } from '@/modules/socket/socket.service';
import {
  UserAccStatus,
  UserLiveStatus,
} from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import {
  AFTER_MATCH_GRACE_MS,
  capacityOf,
  CHALLENGE_COOLDOWN_MS,
  compareListRows,
  COUNTDOWN_MS,
  EMPTY_CLOSE_MS,
  INVITE_TTL_MS,
  isTimed,
  legacyModeType,
  LIST_LIMIT,
  LIST_REFRESH_S,
  MEMBER_SILENT_MS,
  nextHost,
  PASSWORD_COOLDOWN_MS,
  PASSWORD_TRIES,
  PASSWORD_TRIES_WINDOW_MS,
  passwordValid,
  randomRoomCode,
  ROOM_ID_ATTEMPTS,
  SPECTATOR_CAP,
  SPECTATOR_SILENT_MS,
  spectatable,
  START_LINK_MS,
  startNeeds,
  triesLeft,
} from './custom-room.rules';
import type {
  ClubChallengeDto,
  CreateRoomDto,
  JoinRoomDto,
} from './dto/custom-room.dto';
import {
  CustomRoomRepository,
  RoomDuplicateError,
  type RoomRow,
  type RoomUpdate,
} from './repositories/custom-room.repository';
import type {
  RoomClubChallenge,
  RoomInvite,
  RoomMember,
  RoomSpectator,
} from './schemas/custom-room.schema';
import {
  ROOM_ERRORS,
  ROOM_LIST_ALL,
  ROOM_MODES,
  type ClubChallengeView,
  type FriendRoomRow,
  type RoomCloseReason,
  type RoomInviteEvent,
  type RoomListMode,
  type RoomListRow,
  type RoomListView,
  type RoomMode,
  type RoomUpdateEvent,
  type RoomView,
} from './types/custom-room.types';

const CAS_ATTEMPTS = 8;
const oid = (id: string) => new Types.ObjectId(id);
const same = (a: unknown, b: unknown) => String(a) === String(b);

function fail(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): never {
  throw new HttpException(
    { statusCode: status, code, message, ...extra },
    status,
  );
}

/** R18 wrong-try counter per player per room (room `_id`: Room IDs are recycled). */
function passwordTriesKey(room: RoomRow, userId: string): string {
  return `custom-room:pw:${String(room._id)}:${userId}`;
}

/** R18: 429 with the seconds left on the counter's cooldown. */
function cooldown(ttlMs: number): never {
  const ms = ttlMs > 0 ? Math.min(ttlMs, PASSWORD_COOLDOWN_MS) : 1000;
  fail(429, ROOM_ERRORS.PASSWORD_COOLDOWN, 'Too many tries. Try again later.', {
    retry_after_s: Math.ceil(ms / 1000),
  });
}

/** Socket nudge to the room's players; clients re-read `GET /custom-rooms/:id`. */
export const ROOM_UPDATE_EVENT = 'custom-room:update';
/** To a removed player (ROOM-04 'removed' toast). */
export const ROOM_REMOVED_EVENT = 'custom-room:removed';
/** To everyone in a room Lobby Config closed (ROOM-06 'closed'). */
export const ROOM_CLOSED_EVENT = 'custom-room:closed';
/**
 * To spectators whose watch ended (G08), `reason`: match_over (the room went
 * back to its lobby), closed, silent (slot lapsed) or left.
 */
export const SPECTATE_ENDED_EVENT = 'custom-room:spectate:ended';
/** Invitee card (ROOM-05a). Not the legacy `room:invite:received`: the old invite card must not open for it. */
export const INVITE_RECEIVED_EVENT = 'custom-room:invite:received';
/** Invitee card ends early: room filled, started or closed (ROOM-05b). */
export const INVITE_ENDED_EVENT = 'custom-room:invite:ended';

/**
 * Custom Rooms (G05): Host-created Public/Private rooms with a server Room ID,
 * password tries, invites, kick, host Start and host pass (Room System
 * R2/R4–R26/R33, Friend R30/R31, Lobby Config R6). Their matches are tickets
 * with `room_kind: custom`: zero progression (Room R2, GMS R17), FRIENDLY in
 * Match History. Photon session name = the Room ID.
 */
@Injectable()
export class CustomRoomService implements OnModuleInit {
  private readonly logger = new Logger(CustomRoomService.name);

  constructor(
    private readonly repo: CustomRoomRepository,
    private readonly clock: ClockService,
    private readonly config: RemoteConfigService,
    private readonly modeGate: ModeGateService,
    @Inject(forwardRef(() => MatchService))
    private readonly matches: MatchService,
    @Inject(forwardRef(() => MatchRepository))
    private readonly matchRepo: MatchRepository,
    @Inject(forwardRef(() => FriendCardService))
    private readonly cards: FriendCardService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqs: FriendReqService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recent: RecentPlayerService,
    @Inject(forwardRef(() => PlayerBlockService))
    private readonly blocks: PlayerBlockService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gamemodes: GamemodeService,
    @Inject(forwardRef(() => SocketService))
    private readonly sockets: SocketService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit(): void {
    this.matches.setCustomRoomGate({
      assertTicket: (userId, body) => this.assertTicket(userId, body),
      matchLinked: (body, matchId) => this.matchLinked(body, matchId),
      clubEndsAt: (body) => this.clubEndsAt(body),
    });
  }

  // ── List (ROOM-01 / ROOM-04) ──────────────────────────────────────────

  /** `mode` = one tab, or `all`: every live mode in one list (Room #13). */
  async list(userId: string, mode: RoomListMode): Promise<RoomListView> {
    const now = this.clock.now();
    const open: RoomRow[] = [];
    const modes: readonly RoomMode[] =
      mode === ROOM_LIST_ALL ? ROOM_MODES : [mode];
    // Only joinable rows come back; a time rule (silent player, mode off)
    // may still change one, so each is brought up to date and re-checked.
    const rows = await this.repo.listOpen(
      modes.map((m) => ({ mode: m, timed: isTimed(m) })),
      LIST_LIMIT,
    );
    for (const raw of rows) {
      const room = await this.reconcile(raw, now);
      if (room && listed(room, now)) open.push(room);
    }
    const at = (r: RoomRow) => (r.createdAt ?? now).getTime();
    open.sort((a, b) =>
      compareListRows(
        { open: a.capacity - a.members.length, createdAt: at(a) },
        { open: b.capacity - b.members.length, createdAt: at(b) },
      ),
    );
    const cards = await this.cards.cards(
      userId,
      open.map((r) => String(r.hostId)),
    );
    const mine = await this.repo.findActiveByMember(userId);
    return {
      mode,
      rooms: open.map((room): RoomListRow => {
        const host = cards.get(String(room.hostId))?.card;
        return {
          room_id: room.code,
          mode: room.mode,
          visibility: room.visibility,
          players: room.members.length,
          capacity: room.capacity,
          host: {
            player_id: host?.player_id ?? '',
            username: host?.username ?? '',
          },
          state: room.state,
          created_at: new Date(at(room)).toISOString(),
          ends_at: room.clubEndsAt?.getTime() ?? null,
        };
      }),
      my_room_id: mine?.code ?? null,
      refresh_s: LIST_REFRESH_S,
      // stamped after the reads, like the room view (client clock skew)
      server_time: this.clock.now().getTime(),
    };
  }

  // ── Create (ROOM-02) ──────────────────────────────────────────────────

  async create(
    userId: string,
    dto: CreateRoomDto,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    await this.modeGate.assertCanStart(dto.mode, 'custom', lang);
    const priv = dto.visibility === 'private';
    if (priv && !passwordValid(dto.password)) {
      fail(400, ROOM_ERRORS.PASSWORD_REQUIRED, 'Use 4 to 8 characters.');
    }
    await this.refuseIfInRoom(userId);
    const lobby = await this.config.get('lobby');
    const now = this.clock.now();
    for (let i = 0; i < ROOM_ID_ATTEMPTS; i++) {
      const code = randomRoomCode();
      try {
        const room = await this.repo.insert({
          code,
          activeCode: code,
          mode: dto.mode,
          visibility: dto.visibility,
          password: priv ? dto.password! : null,
          capacity: capacityOf(dto.mode, lobby),
          state: 'waiting',
          hostId: oid(userId),
          members: [{ userId: oid(userId), joinedAt: now, seenAt: now }],
          activeMembers: [oid(userId)],
          leftHosts: [],
          kicked: [],
          invites: [],
          startsAt: null,
          fusionSession: null,
          matchId: null,
          matches: 0,
          emptySince: null,
          clubChallenge: null,
          clubEndsAt: null,
          closedReason: null,
          closedAt: null,
        });
        await this.setLive(userId, room);
        return this.view(userId, room, lang);
      } catch (err) {
        if (!(err instanceof RoomDuplicateError)) throw err;
        if (err.index === 'member') await this.refuseIfInRoom(userId);
      }
    }
    fail(503, ROOM_ERRORS.NO_ROOM_ID, 'No Room ID is free, try again');
  }

  // ── Read (ROOM-06) ────────────────────────────────────────────────────

  /** `GET /custom-rooms/:id`: also the lobby heartbeat (poll every 5 s). */
  async read(
    userId: string,
    code: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const now = this.clock.now();
    let room = await this.repo.findActiveByCode(code);
    if (room?.members.some((m) => same(m.userId, userId))) {
      await this.repo.touchMember(room._id, userId, now);
    } else if (room && watchers(room).some((w) => same(w.userId, userId))) {
      await this.repo.touchSpectator(room._id, userId, now);
    }
    // A closed room frees its Room ID at once (R7): 404; the close reason
    // reached its players with `custom-room:closed`.
    room = room ? await this.reconcile(room, now) : null;
    if (!room) fail(404, ROOM_ERRORS.ROOM_NOT_FOUND, 'Room not found');
    return this.view(userId, room, lang);
  }

  /** The Captain's own active room (lobby return, `my_room_id`). */
  async mine(
    userId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView | null> {
    const room = await this.repo.findActiveByMember(userId);
    if (!room) return null;
    const live = await this.reconcile(room, this.clock.now());
    return live ? this.view(userId, live, lang) : null;
  }

  // ── Join (ROOM-01 Join, ROOM-03, Friend R31) ─────────────────────────

  async join(
    userId: string,
    code: string,
    dto: JoinRoomDto,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    return this.enter(userId, code, { password: dto.password ?? null }, lang);
  }

  /** Friend R31 / Room R33: a friend's public room, straight in. */
  async joinFriend(
    userId: string,
    playerId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const friend = await this.users.findStatusByPlayerId(playerId);
    if (!friend) fail(404, ROOM_ERRORS.PLAYER_NOT_FOUND, 'Player not found');
    const friends = await this.friendReqs.getAllFriendIds(userId);
    if (!friends.some((id) => same(id, friend.id))) {
      fail(403, ROOM_ERRORS.NOT_FRIEND, 'Join is for friends only');
    }
    const room = await this.repo.findActiveByMember(friend.id);
    if (!room) fail(404, ROOM_ERRORS.ROOM_NOT_FOUND, 'Room not found');
    if (room.visibility !== 'public') {
      fail(
        403,
        ROOM_ERRORS.ROOM_PRIVATE,
        'A private room needs its password or an invite',
      );
    }
    return this.enter(userId, room.code, { friend: true }, lang);
  }

  /**
   * Friends' rooms for SOC-09 rows and the Mini-Card: `join` while a friend
   * is in a public room a Join can enter now (Friend R31 / Room R33);
   * `spectate` while a friend plays a running Custom Room match (Replay #6–7).
   */
  async friendRooms(userId: string): Promise<FriendRoomRow[]> {
    const friendIds = await this.friendReqs.getAllFriendIds(userId);
    const rooms = await this.repo.findActiveByMembers(friendIds.map(String));
    const now = this.clock.now();
    const out: FriendRoomRow[] = [];
    const want = new Set(friendIds.map(String));
    for (const raw of rooms) {
      const room = await this.reconcile(raw, now);
      if (!room || room.members.some((m) => same(m.userId, userId))) continue;
      const join = room.visibility === 'public' && joinable(room, now);
      if (!join && !watchable(room, now)) continue;
      const ids = room.members
        .map((m) => String(m.userId))
        .filter((id) => want.has(id));
      const cards = await this.cards.cards(userId, ids);
      for (const id of ids) {
        const card = cards.get(id)?.card;
        if (!card) continue;
        out.push({
          player_id: card.player_id,
          action: join ? 'join' : 'spectate',
          spectators: { count: watchers(room).length, cap: SPECTATOR_CAP },
          room_id: room.code,
          mode: room.mode,
          players: room.members.length,
          capacity: room.capacity,
          state: room.state,
          ends_at: room.clubEndsAt?.getTime() ?? null,
        });
      }
    }
    return out;
  }

  // ── Spectate (Replay #6–10, SOC-19, HUD-24) ──────────────────────────

  /** SOC-09 Spectate row: the room a friend is playing in. */
  async spectateFriend(
    userId: string,
    playerId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const friend = await this.users.findStatusByPlayerId(playerId);
    if (!friend) fail(404, ROOM_ERRORS.PLAYER_NOT_FOUND, 'Player not found');
    const room = await this.repo.findActiveByMember(friend.id);
    if (!room) fail(404, ROOM_ERRORS.ROOM_NOT_FOUND, 'Room not found');
    return this.spectate(userId, room.code, lang);
  }

  /**
   * Replay #6–10: watch a running Custom Room match as a non-playing member
   * of its Fusion session. Friends of any player only (#7), up to 5 apart
   * from the player slots (#10); no ticket (only players get one), voice
   * muted and no text / Emoji sending on the client (#9). One room at a
   * time: a new watch ends the old one; a player of a room cannot watch.
   */
  async spectate(
    userId: string,
    code: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const now = this.clock.now();
      const room = await this.requireActive(code);
      if (room.members.some((m) => same(m.userId, userId))) {
        fail(409, ROOM_ERRORS.ALREADY_PLAYER, 'You are playing in this room', {
          room_id: room.code,
        });
      }
      const list = watchers(room);
      if (list.some((w) => same(w.userId, userId))) {
        await this.repo.touchSpectator(room._id, userId, now);
        return this.view(userId, room, lang);
      }
      // Replay #6 (GDD 2026-11-05): Drift Club rooms are never watched
      if (!isTimed(room.mode)) {
        fail(
          409,
          ROOM_ERRORS.ROOM_NOT_SPECTATABLE,
          'Drift Club rooms cannot be spectated',
          { room_id: room.code },
        );
      }
      if (endingSoon(room, now)) {
        fail(409, ROOM_ERRORS.ROOM_ENDING, 'This room ends soon', {
          room_id: room.code,
        });
      }
      if (!watchable(room, now)) {
        fail(
          409,
          ROOM_ERRORS.ROOM_NOT_LIVE,
          'No match is running in this room',
          { room_id: room.code },
        );
      }
      const friendIds = new Set(
        (await this.friendReqs.getAllFriendIds(userId)).map(String),
      );
      if (!room.members.some((m) => friendIds.has(String(m.userId)))) {
        fail(
          403,
          ROOM_ERRORS.NOT_FRIEND,
          'Only friends of a player can watch this room',
        );
      }
      if ((room.kicked ?? []).some((id) => same(id, userId))) {
        fail(409, ROOM_ERRORS.KICKED, 'The host removed you from this room', {
          room_id: room.code,
        });
      }
      if (list.length >= SPECTATOR_CAP) {
        fail(409, ROOM_ERRORS.SPECTATORS_FULL, 'Spectator slots are full', {
          room_id: room.code,
          cap: SPECTATOR_CAP,
        });
      }
      await this.refuseIfInRoom(userId, room.code);

      const spectator: RoomSpectator = {
        userId: oid(userId),
        joinedAt: now,
        seenAt: now,
      };
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $push: { spectators: spectator },
      });
      if (!updated) continue;
      this.nudge(updated, 'spectator', userId);
      return this.view(userId, updated, lang);
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  /** HUD-24 leave: frees the spectator slot. */
  async unwatch(userId: string, code: string): Promise<{ left: boolean }> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const room = await this.repo.findActiveByCode(code);
      if (!room || !watchers(room).some((w) => same(w.userId, userId))) {
        return { left: false };
      }
      const updated = await this.dropWatchers(room, [userId], 'left');
      if (updated) return { left: true };
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  /** Ends the Captain's watch of any other room (one room at a time). */
  private async stopWatching(userId: string, exceptCode?: string) {
    const other = await this.repo.findActiveBySpectator(userId);
    if (other && other.code !== exceptCode) {
      await this.unwatch(userId, other.code);
    }
  }

  /** Removes spectators and tells them why (`SPECTATE_ENDED_EVENT`). */
  private async dropWatchers(
    room: RoomRow,
    userIds: string[],
    reason: 'left' | 'silent',
  ): Promise<RoomRow | null> {
    const gone = new Set(userIds.map(String));
    const updated = await this.repo.casUpdate(room._id, room.rev, {
      $set: {
        spectators: watchers(room).filter((w) => !gone.has(String(w.userId))),
      },
    });
    if (!updated) return null;
    this.endWatch(room.code, [...gone], reason);
    this.nudge(updated, 'spectator', [...gone][0]);
    return updated;
  }

  private endWatch(
    code: string,
    userIds: string[],
    reason: 'left' | 'silent' | 'match_over' | 'closed',
  ): void {
    for (const id of userIds) {
      this.sockets.emitToUser(id, SPECTATE_ENDED_EVENT, {
        room_id: code,
        reason,
      });
    }
  }

  private async enter(
    userId: string,
    code: string,
    how: { password?: string | null; inviteId?: string; friend?: boolean },
    lang: Language,
  ): Promise<RoomView> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const now = this.clock.now();
      const found = await this.repo.findActiveByCode(code);
      const room = found ? await this.reconcile(found, now) : null;
      if (!room) fail(404, ROOM_ERRORS.ROOM_NOT_FOUND, 'Room not found');
      if (room.members.some((m) => same(m.userId, userId))) {
        return this.view(userId, room, lang);
      }
      await this.modeGate.assertCanStart(room.mode, 'custom', lang);
      if (room.leftHosts.some((id) => same(id, userId))) {
        fail(
          409,
          ROOM_ERRORS.HOST_LEFT,
          'You left this room as its host and cannot come back',
        );
      }
      if ((room.kicked ?? []).some((id) => same(id, userId))) {
        fail(409, ROOM_ERRORS.KICKED, 'The host removed you from this room', {
          room_id: room.code,
        });
      }
      if (endingSoon(room, now)) {
        fail(409, ROOM_ERRORS.ROOM_ENDING, 'This room ends soon', {
          room_id: room.code,
        });
      }
      if (!joinable(room, now)) {
        fail(409, ROOM_ERRORS.ROOM_STARTED, 'This room has started');
      }
      if (room.members.length >= room.capacity) {
        fail(409, ROOM_ERRORS.ROOM_FULL, `Room ${room.code} just filled.`, {
          room_id: room.code,
        });
      }
      const invite = how.inviteId
        ? room.invites.find((i) => i.id === how.inviteId)
        : undefined;
      if (room.visibility === 'private' && !invite && !how.friend) {
        await this.checkPassword(room, userId, how.password ?? null);
      }
      await this.refuseIfInRoom(userId);

      const member: RoomMember = {
        userId: oid(userId),
        joinedAt: now,
        seenAt: now,
      };
      const filled = room.members.length + 1 >= room.capacity;
      const set: Record<string, unknown> = { emptySince: null };
      if (!room.hostId) set.hostId = oid(userId);
      const invites = room.invites.map((i) =>
        invite && i.id === invite.id
          ? { ...i, state: 'accepted' as const }
          : filled && i.state === 'invited'
            ? { ...i, state: 'expired' as const, expiresAt: now }
            : i,
      );
      let updated: RoomRow | null;
      try {
        updated = await this.repo.casUpdate(room._id, room.rev, {
          $push: { members: member, activeMembers: oid(userId) },
          $set: { ...set, invites },
        });
      } catch (err) {
        if (err instanceof RoomDuplicateError)
          await this.refuseIfInRoom(userId);
        throw err;
      }
      if (!updated) continue;
      if (filled) this.endInvites(room, 'filled', invite?.id);
      await this.afterJoin(updated, userId);
      return this.view(userId, updated, lang);
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  /**
   * R17/R18: 5 tries per player per room, then 60 s. A try is counted in
   * Redis before the password is compared, so parallel guesses each use one
   * and nothing past the 5th is ever checked. The right password clears it.
   */
  private async checkPassword(
    room: RoomRow,
    userId: string,
    password: string | null,
  ): Promise<void> {
    const key = passwordTriesKey(room, userId);
    if (!password) {
      if (Number(await this.redis.get(key)) >= PASSWORD_TRIES) {
        cooldown(await this.redis.pttl(key));
      }
      fail(400, ROOM_ERRORS.PASSWORD_REQUIRED, 'This room needs its password');
    }
    const { count, ttlMs } = await this.redis.countAttempt(
      key,
      PASSWORD_TRIES_WINDOW_MS,
      PASSWORD_TRIES,
      PASSWORD_COOLDOWN_MS,
    );
    if (count > PASSWORD_TRIES) cooldown(ttlMs);
    if (password === room.password) {
      await this.redis.del(key);
      return;
    }
    if (count === PASSWORD_TRIES) cooldown(ttlMs);
    fail(403, ROOM_ERRORS.WRONG_PASSWORD, 'Wrong password', {
      tries_left: triesLeft(count),
    });
  }

  private async afterJoin(room: RoomRow, userId: string): Promise<void> {
    await this.setLive(userId, room);
    // Friend R16: anyone who shared a room → Recent Players (M10 encounters).
    const gameModeId = await this.gameModeId(room.mode);
    for (const m of room.members) {
      if (same(m.userId, userId)) continue;
      try {
        await this.recent.recordEncounter(
          userId,
          String(m.userId),
          gameModeId,
          {
            custom_room: room.code,
          },
        );
      } catch (err) {
        this.logger.warn(`room ${room.code} encounter: ${String(err)}`);
      }
    }
    this.nudge(room, 'joined', userId);
  }

  // ── Leave (ROOM-06f / 06g) ────────────────────────────────────────────

  async leave(userId: string, code: string): Promise<{ left: boolean }> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const room = await this.repo.findActiveByCode(code);
      if (!room || !room.members.some((m) => same(m.userId, userId))) {
        return { left: false };
      }
      const updated = await this.removeMembers(
        room,
        [userId],
        this.clock.now(),
      );
      if (!updated) continue;
      await this.setLiveStatus(userId, UserLiveStatus.ONLINE);
      return { left: true };
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  // ── Kick (ROOM-06c) ───────────────────────────────────────────────────

  async kick(
    userId: string,
    code: string,
    playerId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const target = await this.users.findStatusByPlayerId(playerId);
    if (!target) fail(404, ROOM_ERRORS.PLAYER_NOT_FOUND, 'Player not found');
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const room = await this.requireActive(code);
      this.requireHost(room, userId);
      if (room.state !== 'waiting') {
        fail(
          409,
          ROOM_ERRORS.KICK_NOT_ALLOWED,
          'Players can be removed only before the start',
        );
      }
      if (same(target.id, userId)) {
        fail(409, ROOM_ERRORS.KICK_NOT_ALLOWED, 'Use Leave room');
      }
      if (!room.members.some((m) => same(m.userId, target.id))) {
        fail(404, ROOM_ERRORS.NOT_MEMBER, 'Player is not in this room');
      }
      const updated = await this.removeMembers(
        room,
        [target.id],
        this.clock.now(),
        'kicked',
      );
      if (!updated) continue;
      await this.setLiveStatus(target.id, UserLiveStatus.ONLINE);
      this.sockets.emitToUser(target.id, ROOM_REMOVED_EVENT, {
        room_id: room.code,
      });
      return this.view(userId, updated, lang);
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  // ── Start (ROOM-06d) ──────────────────────────────────────────────────

  async start(
    userId: string,
    code: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const now = this.clock.now();
      const room = await this.requireActive(code);
      this.requireHost(room, userId);
      if (room.state !== 'waiting') {
        fail(409, ROOM_ERRORS.ROOM_STATE, 'The room has already started');
      }
      const needs = startNeeds(room.mode, room.capacity);
      if (room.members.length < needs) {
        fail(
          409,
          ROOM_ERRORS.ROOM_NOT_FULL,
          'Start turns on when every slot is filled',
          { players: room.members.length, needs },
        );
      }
      // LC-R5 / MV-R1: no new match in maintenance or with the mode off.
      await this.modeGate.assertCanStart(room.mode, 'custom', lang);
      const timed = isTimed(room.mode);
      // Drift Club #59: the room time counts from Start (lobby time is not counted).
      const clubEndsAt = timed
        ? null
        : clubRoomEndsAt(now, (await this.config.get('lobby')).club.room_min);
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $set: {
          state: timed ? 'starting' : 'live',
          startsAt: new Date(now.getTime() + (timed ? COUNTDOWN_MS : 0)),
          fusionSession: `cr-${room.code}-${ulid(now)}`,
          matchId: null,
          clubEndsAt,
          invites: timed
            ? room.invites.map((i) =>
                i.state === 'invited'
                  ? { ...i, state: 'expired' as const, expiresAt: now }
                  : i,
              )
            : room.invites,
        },
        $inc: { matches: 1 },
      });
      if (!updated) continue;
      // R21: open invites end at Start (timed modes; Drift Club stays joinable, R26).
      if (timed) this.endInvites(room, 'started');
      for (const m of updated.members) {
        await this.setLiveStatus(String(m.userId), UserLiveStatus.IN_GAME);
      }
      this.nudge(updated, 'start', userId);
      return this.view(userId, updated, lang);
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  // ── Invites (ROOM-07, ROOM-05) ────────────────────────────────────────

  async invite(
    userId: string,
    code: string,
    playerId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const target = await this.users.findStatusByPlayerId(playerId);
    if (!target) fail(404, ROOM_ERRORS.PLAYER_NOT_FOUND, 'Player not found');
    if (target.accStatus === UserAccStatus.BLOCKED || same(target.id, userId)) {
      fail(
        403,
        ROOM_ERRORS.INVITE_NOT_ALLOWED,
        'This player cannot be invited',
      );
    }
    await this.assertCanInvite(userId, target.id);
    const cards = await this.cards.cards(userId, [userId, target.id]);
    const live: UserLiveStatus =
      cards.get(target.id)?.raw.live_status ?? UserLiveStatus.OFFLINE;
    if (live === UserLiveStatus.OFFLINE) {
      fail(409, ROOM_ERRORS.INVITEE_OFFLINE, 'This player is offline');
    }
    if (live === UserLiveStatus.IN_GAME) {
      fail(409, ROOM_ERRORS.INVITEE_BUSY, 'This player is in a match');
    }

    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const now = this.clock.now();
      const room = await this.requireActive(code);
      this.requireHost(room, userId);
      // Drift Club #61: INVITE greys out in the last 5 min (HUD-13zf).
      if (endingSoon(room, now)) {
        fail(409, ROOM_ERRORS.ROOM_ENDING, 'This room ends soon');
      }
      if (!joinable(room, now)) {
        fail(409, ROOM_ERRORS.ROOM_STATE, 'The room has started');
      }
      if (room.members.length >= room.capacity) {
        fail(409, ROOM_ERRORS.ROOM_FULL, `Room ${room.code} is full.`);
      }
      if (room.members.some((m) => same(m.userId, target.id))) {
        fail(409, ROOM_ERRORS.INVITE_NOT_ALLOWED, 'Already in this room');
      }
      if ((room.kicked ?? []).some((id) => same(id, target.id))) {
        fail(409, ROOM_ERRORS.KICKED, 'Removed players cannot come back');
      }
      // R23: a Host who left cannot come back, so an invite could never be accepted
      if ((room.leftHosts ?? []).some((id) => same(id, target.id))) {
        fail(
          409,
          ROOM_ERRORS.HOST_LEFT,
          'This player left this room as its host and cannot come back',
        );
      }
      const pending = room.invites.find(
        (i) =>
          same(i.userId, target.id) &&
          i.state === 'invited' &&
          i.expiresAt > now,
      );
      if (pending) {
        fail(409, ROOM_ERRORS.INVITE_PENDING, 'Already invited', {
          expires_at: pending.expiresAt.toISOString(),
        });
      }
      const invite: RoomInvite = {
        id: nanoid(),
        userId: oid(target.id),
        state: 'invited',
        sentAt: now,
        expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
      };
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $set: {
          invites: [
            ...room.invites.filter((i) => !same(i.userId, target.id)),
            invite,
          ],
        },
      });
      if (!updated) continue;
      const sender = cards.get(userId)?.card;
      if (sender) {
        const event: RoomInviteEvent = {
          invite: {
            id: invite.id,
            room_id: room.code,
            room_code: room.code,
            mode: room.mode,
            mode_type: legacyModeType(room.mode),
            max_players: room.capacity,
            players: room.members.length,
            has_password: room.visibility === 'private',
            expires_at: invite.expiresAt.toISOString(),
            room_ends_at: room.clubEndsAt?.getTime() ?? null,
            sender,
            server_time: this.clock.now().getTime(),
          },
        };
        this.sockets.emitToUser(target.id, INVITE_RECEIVED_EVENT, event);
      }
      return this.view(userId, updated, lang);
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  /** R19: Accept joins directly, no password. */
  async acceptInvite(
    userId: string,
    inviteId: string,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const room = await this.repo.findByInvite(inviteId);
    const invite = room?.invites.find((i) => i.id === inviteId);
    if (!room || !invite || !same(invite.userId, userId)) {
      fail(404, ROOM_ERRORS.INVITE_NOT_FOUND, 'Invite not found');
    }
    const now = this.clock.now();
    if (
      invite.state !== 'invited' ||
      invite.expiresAt <= now ||
      room.state === 'closed'
    ) {
      fail(409, ROOM_ERRORS.INVITE_EXPIRED, 'This invite has expired');
    }
    return this.enter(userId, room.code, { inviteId }, lang);
  }

  /** R20: the Host sees 'Declined'. */
  async declineInvite(userId: string, inviteId: string): Promise<void> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const room = await this.repo.findByInvite(inviteId);
      const invite = room?.invites.find((i) => i.id === inviteId);
      if (!room || !invite || !same(invite.userId, userId)) {
        fail(404, ROOM_ERRORS.INVITE_NOT_FOUND, 'Invite not found');
      }
      if (invite.state !== 'invited') return;
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $set: {
          invites: room.invites.map((i) =>
            i.id === inviteId ? { ...i, state: 'declined' as const } : i,
          ),
        },
      });
      if (!updated) continue;
      if (updated.hostId) {
        this.sockets.emitToUser(String(updated.hostId), ROOM_UPDATE_EVENT, {
          room_id: updated.code,
          rev: updated.rev,
          event: 'invite_declined',
        });
      }
      return;
    }
  }

  /** Friend R30: invite friends or Recent Players; never across a block. */
  private async assertCanInvite(senderId: string, targetId: string) {
    const [friends, recent, blockedByThem, blockedByMe] = await Promise.all([
      this.friendReqs.getAllFriendIds(senderId),
      this.recent.findByRecentPlayerId(senderId, targetId, { _id: 1 }),
      this.blocks.isBlockedBy(senderId, targetId),
      this.blocks.isBlockedBy(targetId, senderId),
    ]);
    if (blockedByThem || blockedByMe) {
      fail(
        403,
        ROOM_ERRORS.INVITE_NOT_ALLOWED,
        'This player cannot be invited',
      );
    }
    if (!friends.some((id) => same(id, targetId)) && !recent) {
      fail(
        403,
        ROOM_ERRORS.INVITE_NOT_ALLOWED,
        'Invite friends or recent players',
      );
    }
  }

  // ── Private Drift Club challenge (Drift Club R16) ─────────────────────

  async clubChallenge(
    userId: string,
    code: string,
    dto: ClubChallengeDto,
    lang: Language = Language.ENGLISH,
  ): Promise<RoomView> {
    const lobby = await this.config.get('lobby');
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const now = this.clock.now();
      const room = await this.requireActive(code);
      this.requireHost(room, userId);
      if (isTimed(room.mode) || room.state !== 'live') {
        fail(409, ROOM_ERRORS.ROOM_STATE, 'Only in a live Drift Club room');
      }
      // Drift Club #16: Start sends the same 10 s invite (after the delivery
      // lead, so every member gets the full ring); the 60 s run after it.
      const { inviteAt, startedAt } = clubHostInviteAt(now);
      // Drift Club #62: no new invite in the last 3 min (HUD-15b), judged
      // where the invite opens, as Auto rooms do.
      if (!clubChallengeAllowed(room.clubEndsAt, inviteAt)) {
        fail(409, ROOM_ERRORS.ROOM_ENDS_SOON, 'ROOM ENDS SOON', {
          ends_at: room.clubEndsAt?.getTime() ?? null,
        });
      }
      const prev = room.clubChallenge;
      if (prev && prev.nextAt > now) {
        fail(409, ROOM_ERRORS.CHALLENGE_COOLDOWN, 'Challenge cooldown', {
          next_at: prev.nextAt.getTime(),
        });
      }
      const endsAt = new Date(
        startedAt.getTime() + lobby.club.challenge_s * 1000,
      );
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $set: {
          clubChallenge: {
            challengeId: dto.challenge_id,
            inviteAt,
            startedAt,
            endsAt,
            nextAt: new Date(endsAt.getTime() + CHALLENGE_COOLDOWN_MS),
          },
        },
      });
      if (!updated) continue;
      // The nudge carries the challenge: the card opens before the re-read.
      this.nudge(updated, 'club_challenge', userId, {
        challenge: challengeView(updated.clubChallenge),
      });
      return this.view(userId, updated, lang);
    }
    fail(409, ROOM_ERRORS.ROOM_BUSY, 'Room is busy, try again');
  }

  // ── Match tickets (MatchService gate) ─────────────────────────────────

  /** A custom ticket names a started room the Captain is in (R2, R22, R26). */
  async assertTicket(userId: string, body: TicketRequestDto): Promise<void> {
    const room = body.room_code
      ? await this.repo.findActiveByCode(body.room_code)
      : null;
    if (!room || !room.members.some((m) => same(m.userId, userId))) {
      throw new ForbiddenException({
        statusCode: 403,
        code: ROOM_ERRORS.NOT_MEMBER,
        message: 'Join the Custom Room before its match',
      });
    }
    if (
      room.mode !== body.mode ||
      (room.state !== 'starting' && room.state !== 'live') ||
      !room.fusionSession ||
      room.fusionSession !== body.fusion_session
    ) {
      throw new ConflictException({
        statusCode: 409,
        code: ROOM_ERRORS.ROOM_STATE,
        message: 'The Host has not started this room',
      });
    }
  }

  async matchLinked(body: TicketRequestDto, matchId: string): Promise<void> {
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const room = body.room_code
        ? await this.repo.findActiveByCode(body.room_code)
        : null;
      if (!room || room.fusionSession !== body.fusion_session) return;
      if (room.matchId && same(room.matchId, matchId)) return;
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $set: { matchId: oid(matchId) },
      });
      if (updated) return;
    }
  }

  /** Drift Club #59: the started room's end, for its match records' clock. */
  async clubEndsAt(body: TicketRequestDto): Promise<Date | null> {
    const room = body.room_code
      ? await this.repo.findActiveByCode(body.room_code)
      : null;
    if (!room || room.fusionSession !== body.fusion_session) return null;
    return room.clubEndsAt ?? null;
  }

  // ── Sweep (empty rooms, silent players, mode switched off) ────────────

  async sweep(limit = 200): Promise<number> {
    const now = this.clock.now();
    let changed = 0;
    for (const room of await this.repo.findAllActive(limit)) {
      try {
        const after = await this.reconcile(room, now);
        if (!after || after.rev !== room.rev) changed++;
      } catch (err) {
        this.logger.warn(`room ${room.code} sweep: ${String(err)}`);
      }
    }
    return changed;
  }

  /**
   * Applies every time-based rule to a room read now; returns the current
   * room, or null when it is closed. Rules: countdown end (R22), expired
   * invites (R21), the match ended (back to the lobby, LC-R6 'first match'),
   * silent lobby players (placeholder), empty rooms (R25), mode switched off
   * (LC-R6, R32).
   */
  private async reconcile(room: RoomRow, now: Date): Promise<RoomRow | null> {
    let current: RoomRow | null = room;
    for (let attempt = 0; attempt < CAS_ATTEMPTS && current; attempt++) {
      const plan = await this.plan(current, now);
      if (!plan) return current.state === 'closed' ? null : current;
      const updated = await this.applyPlan(current, plan, now);
      if (updated) {
        current = updated;
        continue;
      }
      current = await this.repo.findById(room._id);
    }
    return current && current.state !== 'closed' ? current : null;
  }

  private async plan(
    room: RoomRow,
    now: Date,
  ): Promise<
    | { kind: 'close'; reason: RoomCloseReason; message: string | null }
    | { kind: 'update'; update: RoomUpdate; event: string }
    | { kind: 'drop'; userIds: string[] }
    | { kind: 'unwatch'; userIds: string[] }
    | null
  > {
    if (room.state === 'closed') return null;
    const timed = isTimed(room.mode);
    const availability = await this.modeGate.availability(room.mode);
    if (!availability.custom && room.state === 'waiting') {
      return {
        kind: 'close',
        reason: 'mode_off',
        message: pickText(availability.message, Language.ENGLISH),
      };
    }
    if (room.members.length === 0) {
      if (!timed) return { kind: 'close', reason: 'last_left', message: null };
      if (
        room.emptySince &&
        now.getTime() - room.emptySince.getTime() >= EMPTY_CLOSE_MS
      ) {
        return { kind: 'close', reason: 'empty', message: null };
      }
    }
    // Drift Club #63: at 0:00 the room closes for everyone (ROOM-01c).
    if (!timed && room.clubEndsAt && room.clubEndsAt <= now) {
      return { kind: 'close', reason: 'time_ended', message: null };
    }
    if (room.state === 'starting' && room.startsAt && room.startsAt <= now) {
      return {
        kind: 'update',
        update: { $set: { state: 'live' } },
        event: 'live',
      };
    }
    if (timed && (room.state === 'live' || room.state === 'starting')) {
      const back = await this.matchOver(room, now);
      if (back) {
        return {
          kind: 'update',
          update: {
            $set: {
              state: 'waiting',
              startsAt: null,
              fusionSession: null,
              matchId: null,
              // Replay #6: the watched match is over (spectate:ended)
              spectators: [],
              // post-match screens: the silent rule waits for the grace
              'members.$[].seenAt': new Date(
                now.getTime() + AFTER_MATCH_GRACE_MS,
              ),
            },
          },
          event: 'lobby',
        };
      }
    }
    // Lobby players poll every 5 s; Drift Club players keep polling in the room.
    if (room.state === 'waiting' || !timed) {
      const silent = room.members
        .filter((m) => now.getTime() - m.seenAt.getTime() > MEMBER_SILENT_MS)
        .map((m) => String(m.userId));
      if (silent.length > 0) return { kind: 'drop', userIds: silent };
    }
    // Spectators read the room every 10 s while watching (placeholder).
    const lapsedWatchers = watchers(room)
      .filter((w) => now.getTime() - w.seenAt.getTime() > SPECTATOR_SILENT_MS)
      .map((w) => String(w.userId));
    if (lapsedWatchers.length > 0) {
      return { kind: 'unwatch', userIds: lapsedWatchers };
    }
    // Drift Club #61: open invites expire in the last 5 min.
    const ending = endingSoon(room, now);
    const lapsed = (i: RoomInvite) =>
      i.state === 'invited' && (ending || i.expiresAt <= now);
    if (room.invites.some(lapsed)) {
      if (ending) this.endInvites(room, 'ending');
      return {
        kind: 'update',
        update: {
          $set: {
            invites: room.invites.map((i) =>
              lapsed(i)
                ? {
                    ...i,
                    state: 'expired' as const,
                    expiresAt: i.expiresAt <= now ? i.expiresAt : now,
                  }
                : i,
            ),
          },
        },
        event: 'invite_expired',
      };
    }
    return null;
  }

  private async applyPlan(
    room: RoomRow,
    plan: NonNullable<Awaited<ReturnType<CustomRoomService['plan']>>>,
    now: Date,
  ): Promise<RoomRow | null> {
    if (plan.kind === 'drop') {
      const updated = await this.removeMembers(
        room,
        plan.userIds,
        now,
        'silent',
      );
      if (updated) {
        for (const id of plan.userIds) {
          await this.setLiveStatus(id, UserLiveStatus.ONLINE);
        }
      }
      return updated;
    }
    if (plan.kind === 'unwatch') {
      return this.dropWatchers(room, plan.userIds, 'silent');
    }
    if (plan.kind === 'close') {
      const updated = await this.repo.casUpdate(room._id, room.rev, {
        $set: {
          state: 'closed',
          closedReason: plan.reason,
          closedAt: now,
          activeMembers: [],
          spectators: [],
        },
        $unset: { activeCode: 1 },
      });
      if (updated) {
        this.endInvites(room, 'closed');
        this.endWatch(room.code, watcherIds(room), 'closed');
        for (const m of room.members) {
          const id = String(m.userId);
          await this.setLiveStatus(id, UserLiveStatus.ONLINE);
          this.sockets.emitToUser(id, ROOM_CLOSED_EVENT, {
            room_id: room.code,
            reason: plan.reason,
            message: plan.message,
          });
        }
      }
      return updated;
    }
    const updated = await this.repo.casUpdate(room._id, room.rev, plan.update);
    if (updated) {
      if (plan.event === 'lobby') {
        this.endWatch(room.code, watcherIds(room), 'match_over');
        for (const m of updated.members) {
          await this.setLive(String(m.userId), updated);
        }
      }
      this.nudge(updated, plan.event);
    }
    return updated;
  }

  /** The room's match ended (or never got a ticket): back to the lobby. */
  private async matchOver(room: RoomRow, now: Date): Promise<boolean> {
    if (room.state === 'starting') return false;
    if (!room.matchId) {
      const since = room.startsAt?.getTime() ?? now.getTime();
      return now.getTime() - since > START_LINK_MS;
    }
    const match = await this.matchRepo.findById(String(room.matchId));
    return (
      !match ||
      (match.status !== MatchStatus.OPEN && match.status !== MatchStatus.LIVE)
    );
  }

  /** Removes players; passes the Host role (R23/R24); marks an empty room (R25). */
  private async removeMembers(
    room: RoomRow,
    userIds: string[],
    now: Date,
    why: 'left' | 'kicked' | 'silent' = 'left',
  ): Promise<RoomRow | null> {
    const gone = new Set(userIds.map(String));
    const members = room.members.filter((m) => !gone.has(String(m.userId)));
    const hostLeft = room.hostId !== null && gone.has(String(room.hostId));
    const host = hostLeft ? nextHost(members) : null;
    const set: Record<string, unknown> = {
      members,
      activeMembers: members.map((m) => m.userId),
    };
    if (hostLeft) set.hostId = host?.userId ?? null;
    if (members.length === 0) set.emptySince = now;
    if (members.length === 0 && !isTimed(room.mode)) {
      // R25: a Drift Club room closes as soon as the last player leaves.
      Object.assign(set, {
        state: 'closed',
        closedReason: 'last_left',
        closedAt: now,
        spectators: [],
      });
    }
    const update: RoomUpdate = { $set: set };
    if (hostLeft && why === 'left') {
      update.$addToSet = { leftHosts: room.hostId };
    }
    if (why === 'kicked') {
      update.$addToSet = { kicked: { $each: userIds.map(oid) } };
    }
    if (set.state === 'closed') update.$unset = { activeCode: 1 };
    const updated = await this.repo.casUpdate(room._id, room.rev, update);
    if (!updated) return null;
    if (updated.state === 'closed') {
      this.endInvites(room, 'closed');
      this.endWatch(room.code, watcherIds(room), 'closed');
    }
    this.nudge(updated, hostLeft ? 'host' : why, [...gone][0]);
    return updated;
  }

  // ── View ──────────────────────────────────────────────────────────────

  private async view(
    userId: string,
    room: RoomRow,
    lang: Language,
  ): Promise<RoomView> {
    const now = this.clock.now();
    const isHost = room.hostId !== null && same(room.hostId, userId);
    const ids = room.members.map((m) => String(m.userId));
    const inviteIds = isHost ? room.invites.map((i) => String(i.userId)) : [];
    const cards = await this.cards.cards(userId, [...ids, ...inviteIds]);
    const players = room.members
      .filter((m) => cards.has(String(m.userId)))
      .map((m) => ({
        ...cards.get(String(m.userId))!.card,
        host: room.hostId !== null && same(room.hostId, m.userId),
        me: same(m.userId, userId),
        joined_at: m.joinedAt.toISOString(),
      }));
    const needs = startNeeds(room.mode, room.capacity);
    let message: string | null = null;
    if (room.closedReason === 'mode_off') {
      const a = await this.modeGate.availability(room.mode);
      message = pickText(a.message, lang);
    }
    const club = isTimed(room.mode)
      ? null
      : {
          room_s: (await this.config.get('lobby')).club.room_min * 60,
          ends_at: room.clubEndsAt?.getTime() ?? null,
          challenge: challengeView(room.clubChallenge),
        };
    return {
      room_id: room.code,
      mode: room.mode,
      visibility: room.visibility,
      capacity: room.capacity,
      state: room.state,
      host_player_id: room.hostId
        ? (cards.get(String(room.hostId))?.card.player_id ?? '')
        : '',
      is_host: isHost,
      players,
      start_needs: needs,
      can_start:
        isHost && room.state === 'waiting' && room.members.length >= needs,
      starts_at: room.startsAt?.getTime() ?? null,
      fusion_session: room.fusionSession,
      match_id: room.matchId ? String(room.matchId) : null,
      password: isHost ? room.password : null,
      invites: isHost
        ? room.invites
            .filter((i) => cards.has(String(i.userId)))
            .map((i) => ({
              invite_id: i.id,
              player_id: cards.get(String(i.userId))!.card.player_id,
              state:
                i.state === 'invited' && i.expiresAt <= now
                  ? 'expired'
                  : i.state,
              expires_at: i.expiresAt.toISOString(),
            }))
        : [],
      spectators: {
        count: watchers(room).length,
        cap: SPECTATOR_CAP,
        me: watchers(room).some((w) => same(w.userId, userId)),
      },
      club,
      closed_reason: room.closedReason,
      message,
      rev: room.rev,
      // Stamped after the card / config reads: the client's clock skew
      // (ClockSkewS) must not include the server's own work.
      server_time: this.clock.now().getTime(),
    };
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  private async requireActive(code: string): Promise<RoomRow> {
    const found = await this.repo.findActiveByCode(code);
    const room = found ? await this.reconcile(found, this.clock.now()) : null;
    if (!room) fail(404, ROOM_ERRORS.ROOM_NOT_FOUND, 'Room not found');
    return room;
  }

  private requireHost(room: RoomRow, userId: string): void {
    if (!room.members.some((m) => same(m.userId, userId))) {
      fail(403, ROOM_ERRORS.NOT_MEMBER, 'You are not in this room');
    }
    if (!room.hostId || !same(room.hostId, userId)) {
      fail(403, ROOM_ERRORS.NOT_HOST, 'Only the host can do this');
    }
  }

  /**
   * R11: one room at a time (the client offers 'Return to my room'). Past
   * this check the Captain joins, creates or watches a room, so any other
   * watch ends here (G08: one room at a time for spectators too).
   */
  private async refuseIfInRoom(userId: string, watching?: string) {
    const mine = await this.repo.findActiveByMember(userId);
    const live = mine ? await this.reconcile(mine, this.clock.now()) : null;
    if (live?.members.some((m) => same(m.userId, userId))) {
      fail(409, ROOM_ERRORS.ALREADY_IN_ROOM, 'You are already in a room', {
        room_id: live.code,
      });
    }
    await this.stopWatching(userId, watching);
  }

  private endInvites(
    room: RoomRow,
    reason: 'filled' | 'started' | 'closed' | 'ending',
    except?: string,
  ): void {
    const now = this.clock.now();
    for (const i of room.invites) {
      if (i.id === except || i.state !== 'invited' || i.expiresAt <= now) {
        continue;
      }
      this.sockets.emitToUser(String(i.userId), INVITE_ENDED_EVENT, {
        invite_id: i.id,
        room_id: room.code,
        reason,
      });
    }
  }

  private nudge(
    room: RoomRow,
    event: string,
    actorId?: string,
    extra: { challenge?: ClubChallengeView | null } = {},
  ): void {
    const payload: RoomUpdateEvent = {
      room_id: room.code,
      rev: room.rev,
      event,
      actor: actorId ?? null,
      ...(extra.challenge ? { challenge: extra.challenge } : {}),
    };
    for (const m of room.members) {
      this.sockets.emitToUser(String(m.userId), ROOM_UPDATE_EVENT, payload);
    }
    for (const id of watcherIds(room)) {
      this.sockets.emitToUser(id, ROOM_UPDATE_EVENT, payload);
    }
  }

  /** Friends list presence: 4 room / 3 private room / 2 in a match. */
  private async setLive(userId: string, room: RoomRow): Promise<void> {
    await this.setLiveStatus(
      userId,
      room.state === 'waiting'
        ? room.visibility === 'private'
          ? UserLiveStatus.IN_PRIVATE_ROOM
          : UserLiveStatus.IN_ROOM
        : UserLiveStatus.IN_GAME,
    );
  }

  private async setLiveStatus(userId: string, s: UserLiveStatus) {
    try {
      await this.users.setLiveStatus(userId, s);
    } catch (err) {
      this.logger.warn(`live status ${userId}: ${String(err)}`);
    }
  }

  private async gameModeId(mode: RoomMode): Promise<string | null> {
    try {
      const gm = await this.gamemodes.findByCode(mode);
      return gm?._id ? String(gm._id) : null;
    } catch {
      return null;
    }
  }
}

/** Replay #10: the room's spectators (rooms made before G08 have none). */
function watchers(room: RoomRow): RoomSpectator[] {
  return room.spectators ?? [];
}

function watcherIds(room: RoomRow): string[] {
  return watchers(room).map((w) => String(w.userId));
}

/**
 * Replay #6: a running match can be watched. A Drift Club room in its last
 * 5 min closes its Fusion session to newcomers (Drift Club #61), so no new
 * spectators then either.
 */
function watchable(room: RoomRow, now: Date): boolean {
  return spectatable(room.mode, room.state) && !endingSoon(room, now);
}

/**
 * R13: listed while a Captain can join now (open slot, not started; Drift
 * Club after Start too, with TIME LEFT, until its last 5 min).
 */
function listed(room: RoomRow, now: Date): boolean {
  return (
    room.members.length > 0 &&
    room.members.length < room.capacity &&
    joinable(room, now)
  );
}

/**
 * R26: no late join after Start in timed modes; Drift Club any time while
 * open, except its last 5 min (Drift Club #61).
 */
function joinable(room: RoomRow, now: Date): boolean {
  if (room.state === 'closed') return false;
  return isTimed(room.mode) ? room.state === 'waiting' : !endingSoon(room, now);
}

/** Drift Club #61: a started club room in its last 5 min (or past its end). */
function endingSoon(room: RoomRow, now: Date): boolean {
  return !isTimed(room.mode) && clubClosedToJoin(room.clubEndsAt, now);
}

/**
 * Drift Club R16 / #16: `club.challenge` of the room view and of the
 * `club_challenge` nudge (one shape for both).
 */
function challengeView(
  c: RoomClubChallenge | null | undefined,
): ClubChallengeView | null {
  if (!c) return null;
  return {
    challenge_id: c.challengeId,
    invite_at: (c.inviteAt ?? c.startedAt).getTime(),
    started_at: c.startedAt.getTime(),
    ends_at: c.endsAt.getTime(),
    next_at: c.nextAt.getTime(),
  };
}
