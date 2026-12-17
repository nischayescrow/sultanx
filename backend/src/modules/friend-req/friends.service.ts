import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { FriendReqRepository } from './repository/friend-req.repository';
import {
  FRIEND_REQUEST_TTL_DAYS,
  FriendReq,
  FriendReqStatus,
} from './schemas/friend-req.schema';
import { FriendReqService, MAX_FRIENDS } from './friend-req.service';
import { FriendCardService } from './friend-card.service';
import { UserService } from '../user/user.service';
import { PlayerBlockService } from '../player-block/player-block.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { SocketService } from '../socket/socket.service';
import { RedisService } from '../redis/redis.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import {
  GAME_MODE_NAMES,
  isGameModeCode,
} from '../gamemode/types/game-mode-code';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { ClockService } from '../clock/clock.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { MongoEntity } from '@/types/common.type';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import {
  FriendCard,
  FriendEntry,
  FriendListView,
  FriendRelation,
  FriendRequestEntry,
  FriendRequestsView,
  FriendSearchResult,
  FriendSendResult,
  RecentPlayerEntry,
} from './types/friends.types';

/** Pending requests are capped at 50 incoming and 50 outgoing (Friend System R8). */
export const MAX_PENDING_IN = 50;
export const MAX_PENDING_OUT = 50;

/** Error codes the client maps to toasts (M10 client note). */
export const FriendCode = {
  PLAYER_NOT_FOUND: 'PLAYER_NOT_FOUND',
  FRIEND_SELF: 'FRIEND_SELF',
  ALREADY_FRIENDS: 'ALREADY_FRIENDS',
  REQUEST_PENDING: 'REQUEST_PENDING',
  FRIEND_CAP: 'FRIEND_CAP',
  FRIEND_CAP_OTHER: 'FRIEND_CAP_OTHER',
  PENDING_OUT_FULL: 'PENDING_OUT_FULL',
  PENDING_IN_FULL: 'PENDING_IN_FULL',
  BLOCKED_BY_YOU: 'BLOCKED_BY_YOU',
  REQUEST_NOT_FOUND: 'REQUEST_NOT_FOUND',
  NOT_FRIENDS: 'NOT_FRIENDS',
  BLOCK_SELF: 'BLOCK_SELF',
  /** QA-FR B1/B2/B4: the pair lock stayed busy; the client shows its retry toast. */
  FRIEND_BUSY: 'FRIEND_BUSY',
} as const;
export type FriendCode = (typeof FriendCode)[keyof typeof FriendCode];

/** Live list updates for the Requests tab (M10): `friend:request:updated`. */
export type FriendRequestUpdate = {
  request_id: string;
  state: 'accepted' | 'rejected' | 'cancelled';
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * QA-FR B1/B2/B4: send, accept and block hold a short Redis lock on both
 * Captains, so two writes on the same Captain run one after the other
 * (mutual sends, the 200 / 50 caps, a request racing a block).
 */
const LOCK_PREFIX = 'friends:lock:';
const LOCK_TTL_MS = 5_000;
const LOCK_WAIT_MS = 3_000;
const LOCK_RETRY_MS = 25;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Which relation a list shows when two rows exist between the same Captains. */
const RELATION_RANK: Record<FriendRelation, number> = {
  none: 0,
  blocked: 0,
  pending_out: 1,
  pending_in: 2,
  friends: 3,
};

/** Rows store the status as a plain number. */
const statusOf = (row: { status: number }): FriendReqStatus => row.status;

/**
 * Friends suite rules (Friend System FINAL 2026-10-20, M10): search by exact
 * Username or Player ID, requests with silent Reject, 50 / 50 pending caps
 * and 30-day expiry, 200 friends, mutual requests, Recent Players, block.
 * REST and the legacy `friend:*` socket events both run through here.
 */
@Injectable()
export class FriendsService {
  private readonly logger = new Logger(FriendsService.name);

  constructor(
    private readonly repo: FriendReqRepository,
    @Inject(forwardRef(() => FriendReqService))
    private readonly legacy: FriendReqService,
    private readonly cards: FriendCardService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly blocks: PlayerBlockService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recent: RecentPlayerService,
    @Inject(forwardRef(() => SocketService))
    private readonly sockets: SocketService,
    @Inject(forwardRef(() => RedisService))
    private readonly redis: RedisService,
    private readonly gameModes: GamemodeService,
    private readonly i18n: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    private readonly clock: ClockService,
    // BF25 · NT-025: the push for a Captain who is offline.
    @Optional()
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif?: NotifTriggerService,
  ) {}

  // ── Reads ──────────────────────────────────────────────────────────────

  /** SOC-09a: friends with online status, online first then A–Z (R13, R14). */
  async list(userId: string): Promise<{ data: FriendListView }> {
    const now = this.clock.now();
    const friendIds = await this.legacy.getAllFriendIds(userId);
    const [online, cards, incoming] = await Promise.all([
      this.redis.getConnectedUserIds(friendIds),
      this.cards.cards(userId, friendIds),
      this.repo.countIncoming(userId, now),
    ]);
    const onlineSet = new Set(online);
    const friends: FriendEntry[] = [];
    for (const id of friendIds) {
      const c = cards.get(id);
      if (!c) continue;
      const isOnline = onlineSet.has(id);
      const live = c.raw.live_status ?? UserLiveStatus.OFFLINE;
      friends.push({
        ...c.card,
        online: isOnline,
        // Redis owns presence: a lagging stored status must not read offline.
        live_status: isOnline
          ? live === UserLiveStatus.OFFLINE
            ? UserLiveStatus.ONLINE
            : live
          : UserLiveStatus.OFFLINE,
      });
    }
    friends.sort(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        a.username.localeCompare(b.username, 'en', { sensitivity: 'base' }),
    );
    return {
      data: {
        friends,
        count: friends.length,
        cap: MAX_FRIENDS,
        online_count: friends.filter((f) => f.online).length,
        incoming_count: incoming,
      },
    };
  }

  /** SOC-09d: incoming (Accept · Reject) and outgoing (Cancel), newest first (R7, R8). */
  async requests(userId: string): Promise<{ data: FriendRequestsView }> {
    const now = this.clock.now();
    const [incoming, outgoing] = await Promise.all([
      this.repo.listIncoming(userId, now),
      this.repo.listOutgoing(userId, now),
    ]);
    const cards = await this.cards.cards(userId, [
      ...incoming.map((r) => String(r.senderId)),
      ...outgoing.map((r) => String(r.receiverId)),
    ]);
    const entry = (
      r: MongoEntity<FriendReq>,
      otherId: string,
    ): FriendRequestEntry | null => {
      const c = cards.get(otherId);
      if (!c) return null;
      const created = r.createdAt ?? now;
      return {
        request_id: String(r._id),
        player: c.card,
        created_at: created.toISOString(),
        expires_at: (r.expiresAt ?? this.expiryFrom(created)).toISOString(),
      };
    };
    return {
      data: {
        incoming: incoming
          .map((r) => entry(r, String(r.senderId)))
          .filter((e): e is FriendRequestEntry => e !== null),
        outgoing: outgoing
          .map((r) => entry(r, String(r.receiverId)))
          .filter((e): e is FriendRequestEntry => e !== null),
        incoming_cap: MAX_PENDING_IN,
        outgoing_cap: MAX_PENDING_OUT,
      },
    };
  }

  /**
   * SOC-09g/h/i: exact Username (any case) or 10-digit Player ID (R1, R2).
   * Yourself, unknown players and players who blocked you all read as
   * 'No player found' (R4, R11, R22).
   */
  async search(
    userId: string,
    query: string,
  ): Promise<{ data: FriendSearchResult | null }> {
    const q = String(query ?? '').trim();
    if (!q) return { data: null };
    const found = /^\d{10}$/.test(q)
      ? await this.users.findUserByPlayerId(q, { _id: 1 })
      : await this.users.findActiveByUsername(q, { _id: 1 });
    if (!found?._id) return { data: null };
    const targetId = String(found._id);
    if (targetId === userId) return { data: null };
    if (await this.blocks.isBlockedBy(userId, targetId)) return { data: null };

    const [cards, relation] = await Promise.all([
      this.cards.cards(userId, [targetId]),
      this.relationTo(userId, targetId),
    ]);
    const c = cards.get(targetId);
    if (!c) return { data: null };
    return { data: { player: c.card, relation } };
  }

  /**
   * SOC-09f: your last 50 players, last encounter first, with the last mode
   * together and no time (R16–R18, GDD 2026-10-31). Players you blocked are
   * left out (R22).
   */
  async recentPlayers(
    userId: string,
  ): Promise<{ data: RecentPlayerEntry[]; total: number }> {
    const [rows, blocked] = await Promise.all([
      this.recent.listOwnRows(userId),
      this.blocks.listBlocked(userId),
    ]);
    const hidden = new Set(blocked);
    const visible = rows.filter((r) => !hidden.has(String(r.recentPlayerId)));
    const otherIds = visible.map((r) => String(r.recentPlayerId));
    const [cards, relations, modes] = await Promise.all([
      this.cards.cards(userId, otherIds),
      this.relationsTo(userId, otherIds),
      this.modeNames(visible.map((r) => r.gameModeId)),
    ]);
    const data: RecentPlayerEntry[] = [];
    for (const r of visible) {
      const id = String(r.recentPlayerId);
      const c = cards.get(id);
      if (!c) continue;
      data.push({
        player: c.card,
        mode: r.gameModeId ? (modes.get(String(r.gameModeId)) ?? null) : null,
        relation: relations.get(id) ?? 'none',
      });
    }
    return { data, total: data.length };
  }

  /** SET-13: players you blocked, newest first. */
  async blockedList(userId: string): Promise<{ data: FriendCard[] }> {
    const ids = await this.blocks.listBlocked(userId);
    const cards = await this.cards.cards(userId, ids);
    return {
      data: ids
        .map((id) => cards.get(id)?.card)
        .filter((c): c is FriendCard => !!c),
    };
  }

  /**
   * G07 (Chat #16 / #26): the given Captains blocked either way with `userId`
   * (they blocked you or you blocked them), in the order asked. In-match Emoji
   * and voice between them are hidden both ways. No direction is returned.
   * BF70 · TC-660: the client knows the other Captains by their 10-digit
   * Player ID, so either kind of id is taken and answered as it was asked.
   */
  async hiddenAmong(
    userId: string,
    ids: string[],
  ): Promise<{ data: { ids: string[] } }> {
    const [mine, theirs] = await Promise.all([
      this.blocks.listBlocked(userId),
      this.blocks.listBlockers(userId),
    ]);
    const hidden = new Set(
      [...mine, ...theirs].map((id) => String(id).toLowerCase()),
    );
    if (!hidden.size) return { data: { ids: [] } };
    const asked = [...new Set(ids.map((id) => id.toLowerCase()))];
    const userIds = await Promise.all(
      asked.map(async (id) =>
        /^\d{10}$/.test(id)
          ? (await this.users.findStatusByPlayerId(id))?.id.toLowerCase()
          : id,
      ),
    );
    const out = asked.filter((_, i) => {
      const id = userIds[i];
      return !!id && id !== String(userId).toLowerCase() && hidden.has(id);
    });
    return { data: { ids: out } };
  }

  // ── Requests ───────────────────────────────────────────────────────────

  /**
   * Add friend (R5, R9–R12, R22). If they already asked you, you become
   * friends at once (R9). Codes: see `FriendCode`.
   */
  async send(
    senderId: string,
    receiverPlayerId: string,
  ): Promise<{ data: FriendSendResult }> {
    const now = this.clock.now();
    const receiver = /^\d{10}$/.test(receiverPlayerId ?? '')
      ? await this.users.findUserByPlayerId(receiverPlayerId, { _id: 1 })
      : null;
    if (!receiver?._id) throw this.notFound();
    const receiverId = String(receiver._id);
    if (receiverId === senderId) {
      throw this.error(400, FriendCode.FRIEND_SELF, 'You cannot add yourself.');
    }
    return this.withPairLock(senderId, receiverId, () =>
      this.sendLocked(now, senderId, receiverId, receiverPlayerId),
    );
  }

  /** `send` under the pair lock: every check sees the other side's last write. */
  private async sendLocked(
    now: Date,
    senderId: string,
    receiverId: string,
    receiverPlayerId: string,
  ): Promise<{ data: FriendSendResult }> {
    // R22/R23: a player who blocked you reads as not found.
    if (await this.blocks.isBlockedBy(senderId, receiverId)) {
      throw this.notFound();
    }
    if (await this.blocks.hasBlocked(senderId, receiverId)) {
      throw this.error(
        409,
        FriendCode.BLOCKED_BY_YOU,
        'You blocked this Captain. Unblock them in Settings → Blocked Users to add them.',
      );
    }

    const rows = await this.repo.findBetween(senderId, receiverId, now);
    if (rows.some((r) => statusOf(r) === FriendReqStatus.ACCEPTED)) {
      throw this.error(409, FriendCode.ALREADY_FRIENDS, 'Already friends.', {
        relation: 'friends',
      });
    }
    // R9 mutual: their request still waiting makes you friends at once. A request
    // you rejected is gone (Ashish 2026-12-03 Friends #8): adding them back sends
    // a new request, and they become friends only once it is accepted.
    const theirs = rows.find(
      (r) =>
        String(r.senderId) === receiverId &&
        statusOf(r) === FriendReqStatus.PENDING,
    );
    if (!theirs && rows.some((r) => String(r.senderId) === senderId)) {
      throw this.error(
        409,
        FriendCode.REQUEST_PENDING,
        'Friend request already sent.',
        { relation: 'pending_out' },
      );
    }

    await this.assertFriendRoom(senderId, receiverId);

    if (theirs) {
      const accepted = await this.repo.acceptIfStatus(String(theirs._id), [
        FriendReqStatus.PENDING,
      ]);
      if (accepted) {
        await this.repo.deleteOpenBetween(
          senderId,
          receiverId,
          String(theirs._id),
        );
        await this.afterAccepted(String(theirs._id), receiverId, senderId);
        return {
          data: {
            status: 'friends',
            request_id: String(theirs._id),
            player_id: receiverPlayerId,
          },
        };
      }
    }

    const [outCount, inCount] = await Promise.all([
      this.repo.countOutgoing(senderId, now),
      this.repo.countIncoming(receiverId, now),
    ]);
    if (outCount >= MAX_PENDING_OUT) {
      throw this.error(
        409,
        FriendCode.PENDING_OUT_FULL,
        'You have 50 pending requests. Cancel one to send more.',
      );
    }
    if (inCount >= MAX_PENDING_IN) {
      throw this.error(
        409,
        FriendCode.PENDING_IN_FULL,
        "This Captain can't take more requests right now. Try again later.",
      );
    }

    let requestId: string;
    try {
      requestId = await this.createPendingRow(now, senderId, receiverId);
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        throw this.error(
          409,
          FriendCode.REQUEST_PENDING,
          'Friend request already sent.',
          { relation: 'pending_out' },
        );
      }
      throw error;
    }

    await this.legacy.invalidateFriendReqCaches(
      senderId,
      receiverId,
      requestId,
    );
    await this.legacy
      .emitRequestReceived(requestId, senderId, receiverId)
      .catch((err) => this.logger.warn(`request emit failed: ${err}`));
    await this.inviteIfOffline(requestId, senderId, receiverId);

    return {
      data: {
        status: 'pending',
        request_id: requestId,
        player_id: receiverPlayerId,
      },
    };
  }

  /**
   * QA-FR B3: an expired pending row the TTL sweep has not removed yet still
   * holds the unique index; drop it and create the new request once more.
   */
  private async createPendingRow(
    now: Date,
    senderId: string,
    receiverId: string,
  ): Promise<string> {
    const create = async () =>
      String(
        (
          await this.repo.createPending(
            senderId,
            receiverId,
            this.expiryFrom(now),
          )
        )._id,
      );
    try {
      return await create();
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      const cleared = await this.repo.deleteExpiredPending(
        senderId,
        receiverId,
        now,
      );
      if (cleared === 0) throw error;
      return await create();
    }
  }

  /**
   * BF25 · NT-025: an offline receiver gets the push (an online one sees the
   * socket card, replayed on reconnect). Never throws into the request.
   */
  private async inviteIfOffline(
    requestId: string,
    senderId: string,
    receiverId: string,
  ): Promise<void> {
    if (!this.notif) return;
    try {
      const online = await this.redis.getConnectedUserIds([receiverId]);
      if (online.includes(receiverId)) return;
      const names = await this.users.findFullNamesByIds([senderId]);
      const name = names.get(senderId);
      if (!name) return;
      await this.notif.socialInvite({
        userId: receiverId,
        inviteId: requestId,
        name,
        kind: 'friends',
      });
    } catch (err) {
      this.logger.warn(`NT-025 friend request push failed: ${String(err)}`);
    }
  }

  /** Accept (R6). Blocked at 200 friends on either side (R12, SOC-09o). */
  async accept(
    userId: string,
    requestId: string,
  ): Promise<{ data: { player_id: string } }> {
    const req = await this.incomingRequest(userId, requestId);
    const senderId = String(req.senderId);
    await this.withPairLock(userId, senderId, async () => {
      await this.assertFriendRoom(userId, senderId);
      const accepted = await this.repo.acceptIfStatus(requestId, [
        FriendReqStatus.PENDING,
      ]);
      if (!accepted) throw this.requestNotFound();
      // Friends #8: an older request between them (e.g. one this Captain rejected) is gone now.
      await this.repo.deleteOpenBetween(userId, senderId, requestId);
    });
    await this.afterAccepted(requestId, senderId, userId);
    return { data: { player_id: await this.playerIdOf(senderId) } };
  }

  /** Reject (R6): silent. The sender keeps seeing Pending until it expires. */
  async reject(
    userId: string,
    requestId: string,
  ): Promise<{ data: { rejected: true } }> {
    const req = await this.incomingRequest(userId, requestId);
    const done = await this.repo.rejectIfPending(requestId);
    if (!done) throw this.requestNotFound();
    await this.legacy.invalidateFriendReqCaches(
      String(req.senderId),
      userId,
      requestId,
    );
    // Only the rejecter's own devices hear about it.
    this.emitUpdate([userId], { request_id: requestId, state: 'rejected' });
    return { data: { rejected: true } };
  }

  /** Cancel an outgoing request (R7). */
  async cancel(
    userId: string,
    requestId: string,
  ): Promise<{ data: { cancelled: true } }> {
    const now = this.clock.now();
    const req = await this.findLive(requestId, now);
    if (!req || String(req.senderId) !== userId) throw this.requestNotFound();
    const deleted = await this.repo.deleteIfStatus(requestId, [
      FriendReqStatus.PENDING,
      FriendReqStatus.REJECTED,
    ]);
    if (!deleted) throw this.requestNotFound();
    const receiverId = String(req.receiverId);
    await this.legacy.invalidateFriendReqCaches(userId, receiverId, requestId);
    // A rejected request is already gone from the receiver's list.
    const to =
      statusOf(deleted) === FriendReqStatus.PENDING
        ? [userId, receiverId]
        : [userId];
    this.emitUpdate(to, { request_id: requestId, state: 'cancelled' });
    return { data: { cancelled: true } };
  }

  /** Remove friend (R15): silent and mutual; re-adding is allowed. */
  async remove(
    userId: string,
    friendPlayerId: string,
  ): Promise<{ data: { removed: true } }> {
    const friend = await this.users.findStatusByPlayerId(friendPlayerId);
    if (!friend) throw this.notFriends();
    const removed = await this.endFriendship(userId, friend.id);
    if (!removed) throw this.notFriends();
    return { data: { removed: true } };
  }

  // ── Block ──────────────────────────────────────────────────────────────

  /**
   * Block (R21–R23, SOC-09k): ends a friendship, turns their pending request
   * into a silent reject and withdraws yours. Nobody is told.
   */
  async block(
    userId: string,
    playerId: string,
  ): Promise<{ data: { blocked: true } }> {
    const target = await this.users.findStatusByPlayerId(playerId);
    if (!target) throw this.notFound();
    if (target.id === userId) {
      throw this.error(
        400,
        FriendCode.BLOCK_SELF,
        'You cannot block yourself.',
      );
    }
    await this.withPairLock(userId, target.id, () =>
      this.blockLocked(userId, target.id),
    );
    return { data: { blocked: true } };
  }

  /** `block` under the pair lock, so a request sent at the same moment cannot outlive it (QA-FR B4). */
  private async blockLocked(userId: string, targetId: string): Promise<void> {
    const target = { id: targetId };
    await this.blocks.add(userId, target.id);

    const now = this.clock.now();
    const rows = await this.repo.findBetween(userId, target.id, now);
    for (const r of rows) {
      const id = String(r._id);
      if (statusOf(r) === FriendReqStatus.ACCEPTED) {
        await this.endFriendship(userId, target.id);
      } else if (String(r.senderId) === target.id) {
        if (statusOf(r) === FriendReqStatus.PENDING) {
          await this.repo.rejectIfPending(id);
          this.emitUpdate([userId], { request_id: id, state: 'rejected' });
        }
      } else {
        const deleted = await this.repo.deleteIfStatus(id, [
          FriendReqStatus.PENDING,
          FriendReqStatus.REJECTED,
        ]);
        if (deleted) {
          const to =
            statusOf(deleted) === FriendReqStatus.PENDING
              ? [userId, target.id]
              : [userId];
          this.emitUpdate(to, { request_id: id, state: 'cancelled' });
        }
      }
      await this.legacy.invalidateFriendReqCaches(userId, target.id, id);
    }
  }

  /** SET-13 Unblock (and its Undo is another block). */
  async unblock(
    userId: string,
    playerId: string,
  ): Promise<{ data: { unblocked: boolean } }> {
    const target = await this.users.findStatusByPlayerId(playerId);
    if (!target) throw this.notFound();
    const unblocked = await this.blocks.remove(userId, target.id);
    return { data: { unblocked } };
  }

  // ── Legacy socket bridge ───────────────────────────────────────────────

  /** HTTP error → `{ status, code, message }` for the legacy socket `message` event. */
  static socketError(error: unknown): {
    status: number;
    code?: string;
    message?: string;
  } {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { code?: string; message?: string };
      return {
        status: error.getStatus(),
        code: body?.code,
        message: body?.message,
      };
    }
    return { status: 500 };
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  /** Relation badge for one player (R10). */
  async relationTo(userId: string, otherId: string): Promise<FriendRelation> {
    return (await this.relationsTo(userId, [otherId])).get(otherId) ?? 'none';
  }

  private async relationsTo(
    userId: string,
    otherIds: string[],
  ): Promise<Map<string, FriendRelation>> {
    const [rows, blocked] = await Promise.all([
      this.repo.findRelations(userId, otherIds, this.clock.now()),
      this.blocks.listBlocked(userId),
    ]);
    const blockedSet = new Set(blocked);
    const out = new Map<string, FriendRelation>();
    for (const r of rows) {
      const mine = String(r.senderId) === userId;
      const other = mine ? String(r.receiverId) : String(r.senderId);
      let rel: FriendRelation | null = null;
      if (statusOf(r) === FriendReqStatus.ACCEPTED) rel = 'friends';
      else if (mine) rel = 'pending_out';
      else if (statusOf(r) === FriendReqStatus.PENDING) rel = 'pending_in';
      // Friends #8: their new request (Accept) wins over your old one they rejected (Pending)
      if (rel && RELATION_RANK[rel] > RELATION_RANK[out.get(other) ?? 'none'])
        out.set(other, rel);
    }
    for (const id of otherIds) {
      if (blockedSet.has(id)) out.set(id, 'blocked');
    }
    return out;
  }

  /**
   * Runs `run` while holding the lock of both Captains (sorted, so two calls
   * never wait on each other crosswise). Waits up to 3 s, then FRIEND_BUSY.
   */
  private async withPairLock<T>(
    a: string,
    b: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const keys = [...new Set([a, b])].sort().map((id) => LOCK_PREFIX + id);
    const token = randomUUID();
    const held: string[] = [];
    const release = () =>
      Promise.all(
        held
          .splice(0)
          .map((k) => this.redis.unlock(k, token).catch(() => false)),
      );
    const deadline = Date.now() + LOCK_WAIT_MS;
    try {
      for (;;) {
        for (const key of keys) {
          if (!(await this.redis.tryLock(key, token, LOCK_TTL_MS))) break;
          held.push(key);
        }
        if (held.length === keys.length) break;
        await release();
        if (Date.now() >= deadline) {
          throw this.error(
            409,
            FriendCode.FRIEND_BUSY,
            "Couldn't reach the server. Try again.",
          );
        }
        await sleep(LOCK_RETRY_MS + Math.floor(Math.random() * LOCK_RETRY_MS));
      }
      return await run();
    } finally {
      await release();
    }
  }

  /** At 200 friends Add and Accept are refused (R12). */
  private async assertFriendRoom(meId: string, otherId: string): Promise<void> {
    const [mine, theirs] = await Promise.all([
      this.repo.countAcceptedFriends(meId),
      this.repo.countAcceptedFriends(otherId),
    ]);
    if (mine >= MAX_FRIENDS) {
      throw this.error(
        409,
        FriendCode.FRIEND_CAP,
        'Friend list is full (200). Remove a friend to add more.',
      );
    }
    if (theirs >= MAX_FRIENDS) {
      throw this.error(
        409,
        FriendCode.FRIEND_CAP_OTHER,
        "This Captain's friend list is full.",
      );
    }
  }

  /** Caches, both live lists, and the sender's toast after an accept. */
  private async afterAccepted(
    requestId: string,
    senderId: string,
    receiverId: string,
  ): Promise<void> {
    await this.legacy.invalidateFriendReqCaches(
      senderId,
      receiverId,
      requestId,
    );
    this.emitUpdate([senderId, receiverId], {
      request_id: requestId,
      state: 'accepted',
    });
    await Promise.all([
      this.sockets
        .emitFriendshipAccepted(senderId, receiverId)
        .catch((err) => this.logger.warn(`accept presence: ${err}`)),
      this.notifyAccepted(senderId, receiverId).catch((err) =>
        this.logger.warn(`accept toast: ${err}`),
      ),
    ]);
  }

  /** The legacy "accepted your request" toast to the sender (unchanged copy). */
  private async notifyAccepted(senderId: string, receiverId: string) {
    const [lang, receiver] = await Promise.all([
      this.gameSettings.getUserLang(senderId),
      this.users.findLeanById(receiverId, { firstName: 1, lastName: 1 }),
    ]);
    const name =
      (receiver?.firstName ?? '') +
      (receiver?.lastName ? ` ${receiver.lastName}` : '');
    this.sockets.emitToUser(senderId, 'message', {
      status: 200,
      message: `${this.i18n.translateByI18('common.YourFriendReqAccepted', lang)} ${name}`,
    });
  }

  /** Deletes an accepted friendship and tells both clients to refresh. */
  private async endFriendship(
    userId: string,
    otherId: string,
  ): Promise<boolean> {
    const rows = await this.repo.findBetween(userId, otherId, this.clock.now());
    const row = rows.find((r) => statusOf(r) === FriendReqStatus.ACCEPTED);
    if (!row) return false;
    const deleted = await this.repo.deleteIfStatus(String(row._id), [
      FriendReqStatus.ACCEPTED,
    ]);
    if (!deleted) return false;
    await this.legacy.invalidateFriendReqCaches(
      userId,
      otherId,
      String(row._id),
    );
    await Promise.all([
      this.sockets.emitUnfriend(otherId),
      this.sockets.emitFriendshipRemoved(userId, otherId),
    ]).catch((err) => this.logger.warn(`unfriend emit: ${err}`));
    return true;
  }

  private emitUpdate(userIds: string[], payload: FriendRequestUpdate): void {
    for (const id of userIds) {
      this.sockets.emitToUser(id, 'friend:request:updated', payload);
    }
  }

  private async incomingRequest(
    userId: string,
    requestId: string,
  ): Promise<MongoEntity<FriendReq>> {
    const req = await this.findLive(requestId, this.clock.now());
    if (!req || statusOf(req) !== FriendReqStatus.PENDING) {
      throw this.requestNotFound();
    }
    if (String(req.receiverId) !== userId) {
      throw new ForbiddenException({
        code: 'FRIEND_REQUEST_FORBIDDEN',
        message: 'You cannot respond to this friend request.',
      });
    }
    return req;
  }

  private async findLive(
    requestId: string,
    now: Date,
  ): Promise<MongoEntity<FriendReq> | null> {
    if (!/^[a-f0-9]{24}$/i.test(requestId ?? '')) return null;
    const req = await this.repo.findById(requestId).catch(() => null);
    if (!req) return null;
    if (req.expiresAt && new Date(req.expiresAt) <= now) return null;
    return req;
  }

  private async modeNames(
    ids: unknown[],
  ): Promise<Map<string, { code: string | null; name: string }>> {
    const unique = [...new Set(ids.filter(Boolean).map((id) => String(id)))];
    const out = new Map<string, { code: string | null; name: string }>();
    await Promise.all(
      unique.map(async (id) => {
        try {
          const { data } = await this.gameModes.findById(id, true);
          out.set(id, {
            code: data.code ?? null,
            // BF70 · TC-183: a known mode by its code ("Drift Duel"), not the row's own text
            name:
              (isGameModeCode(data.code) && GAME_MODE_NAMES[data.code]) ||
              (data.name?.en ?? data.identity),
          });
        } catch {
          // Deleted mode: the row shows the time only.
        }
      }),
    );
    return out;
  }

  private async playerIdOf(userId: string): Promise<string> {
    return (await this.users.getPlayerIdByUserId(userId)) ?? '';
  }

  private expiryFrom(from: Date): Date {
    return new Date(from.getTime() + FRIEND_REQUEST_TTL_DAYS * DAY_MS);
  }

  /** `extra`: e.g. the current `relation` on a refused repeat request (R10). */
  private error(
    status: 400 | 409,
    code: FriendCode,
    message: string,
    extra?: { relation: FriendRelation },
  ) {
    return status === 400
      ? new BadRequestException({ code, message, ...extra })
      : new ConflictException({ code, message, ...extra });
  }

  private notFound() {
    return new NotFoundException({
      code: FriendCode.PLAYER_NOT_FOUND,
      message: 'No player found.',
    });
  }

  private notFriends() {
    return new NotFoundException({
      code: FriendCode.NOT_FRIENDS,
      message: 'Not friends.',
    });
  }

  private requestNotFound() {
    return new NotFoundException({
      code: FriendCode.REQUEST_NOT_FOUND,
      message: 'This request is no longer available.',
    });
  }
}
