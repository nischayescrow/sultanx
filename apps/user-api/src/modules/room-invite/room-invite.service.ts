import {
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { nanoid } from 'nanoid';
import { Server, Socket } from 'socket.io';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import { SocketService } from '../socket/socket.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { FindByIdFullUserType } from '../user/types/user.type';
import { UserAccStatus } from '../user/schemas/user.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  RoomInviteRedisRecord,
  RoomInviteSocketResult,
} from './types/room-invite.type';

const ROOM_INVITE_TTL_SECONDS = 5 * 60;
const ROOM_INVITE_KEY_PREFIX = 'roomInvite:';

@Injectable()
export class RoomInviteService {
  private readonly logger = new Logger(RoomInviteService.name);

  constructor(
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInvService: PlayerInventoryService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recentPlayerService: RecentPlayerService,
  ) {}

  /** Redis key for a short-lived room invite payload. */
  private inviteKey(inviteId: string): string {
    return `${ROOM_INVITE_KEY_PREFIX}${inviteId}`;
  }

  /** Resolve i18n string for a user (falls back to English). */
  private async msgForUser(
    userId: string | undefined,
    key: string,
    args?: Record<string, unknown>,
  ): Promise<string> {
    const lang = userId
      ? await this.gameSettingService.getUserLang(String(userId))
      : Language.ENGLISH;
    return this.localService.translateByI18(key, lang, args);
  }

  /** Emit a localized `message` event to the acting socket user. */
  private async emitSocketMessage(
    client: Socket,
    status: number,
    key: string,
    extra?: Record<string, unknown>,
    args?: Record<string, unknown>,
  ): Promise<void> {
    const message = await this.msgForUser(
      client.data?.user ? String(client.data.user) : undefined,
      key,
      args,
    );
    client.emit('message', { status, message, ...extra });
  }

  /**
   * Invite target must be an accepted friend or appear on either user's
   * recent-players list (matched together recently).
   */
  private async canInviteReceiver(
    senderId: string,
    receiverId: string,
  ): Promise<boolean> {
    const friendIds = await this.friendReqService.getAllFriendIds(senderId);
    if (friendIds.some((id) => String(id) === receiverId)) {
      return true;
    }

    const recent = await this.recentPlayerService.findByRecentPlayerId(
      senderId,
      receiverId,
      { _id: 1 },
    );
    return !!recent;
  }

  /** Validate receiver online, store invite in Redis, emit room:invite:received. */
  async sendRoomInvite(
    client: Socket,
    server: Server,
    payload: {
      receiver_id: string;
      room_id: string;
      mode_type: number;
      max_players: number;
      has_password: boolean;
    },
  ): Promise<RoomInviteSocketResult> {
    try {
      if (!client.data.user) {
        throw new UnauthorizedException('User not found!');
      }

      const senderId = String(client.data.user);
      const senderBlocked = await this.rejectIfBlocked(client, senderId);
      if (senderBlocked === 'blocked') {
        return { ok: false, status: 403 };
      }
      if (senderBlocked === 'missing') {
        await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
        return { ok: false, status: 400 };
      }

      const receiver = await this.userService.findStatusByPlayerId(
        payload.receiver_id,
      );

      if (!receiver) {
        await this.emitSocketMessage(client, 400, 'common.ReceiverNotFound');
        return { ok: false, status: 400 };
      }

      if (receiver.accStatus === UserAccStatus.BLOCKED) {
        await this.emitSocketMessage(client, 403, 'common.AccountBlocked', {
          code: 'ACCOUNT_BLOCKED',
        });
        return { ok: false, status: 403 };
      }

      if (receiver.id === senderId) {
        await this.emitSocketMessage(client, 400, 'common.CannotInviteSelf');
        return { ok: false, status: 400 };
      }

      const receiverId = receiver.id;

      const allowed = await this.canInviteReceiver(senderId, receiverId);
      if (!allowed) {
        await this.emitSocketMessage(
          client,
          403,
          'common.CanOnlyInviteFriendOrRecent',
          { code: 'INVITE_NOT_ALLOWED' },
        );
        return { ok: false, status: 403 };
      }

      const receiverDelivery =
        await this.socketService.inspectReceiverDeliveryState(
          server,
          receiverId,
        );

      if (receiverDelivery.socketsInRoom <= 0) {
        await this.emitSocketMessage(client, 400, 'common.ReceiverNotOnline', {
          code: 'RECEIVER_OFFLINE',
        });
        return { ok: false, status: 400 };
      }

      const receiverLang = await this.gameSettingService.getUserLang(
        receiverId,
      );

      let sender: FindByIdFullUserType | null = null;
      try {
        sender = await this.userService.findByIdFullDoc(
          senderId,
          false,
          receiverLang,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
          return { ok: false, status: 400 };
        }
        throw error;
      }

      if (!sender?._id) {
        await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
        return { ok: false, status: 400 };
      }

      const inviteId = nanoid();
      const record: RoomInviteRedisRecord = {
        id: inviteId,
        room_id: payload.room_id,
        mode_type: payload.mode_type,
        max_players: payload.max_players,
        has_password: payload.has_password,
        senderId,
        receiverId,
        createdAt: new Date().toISOString(),
      };

      await this.redisService.set(
        this.inviteKey(inviteId),
        record,
        ROOM_INVITE_TTL_SECONDS,
      );

      const senderInventory = await this.findSenderInventoryEqp(senderId);
      const receivedEvent = this.buildRoomInviteReceivedPayload(
        {
          inviteId,
          roomId: payload.room_id,
          modeType: payload.mode_type,
          maxPlayers: payload.max_players,
          hasPassword: payload.has_password,
          senderPlayerId: String(sender.playerId),
          firstName: sender.firstName,
          lastName: sender.lastName,
          rankText: sender.rankText,
          rankId: sender.rank,
          level: sender.level,
          picture: sender.picture,
          eqpAvatarFrame: senderInventory.eqpAvatarFrame,
          eqpNameFrame: senderInventory.eqpNameFrame,
          eqpAvatar: senderInventory.eqpAvatar,
        },
        receiverLang,
      );

      const receiverRoom = this.socketService.getUserRoom(receiverId);
      server.to(receiverRoom).emit('room:invite:received', receivedEvent);

      await this.emitSocketMessage(client, 200, 'common.MatchInviteSent');

      return { ok: true, status: 200 };
    } catch (error: unknown) {
      this.logger.error(
        `sendRoomInvite failed userId=${client.data?.user}: ${
          error instanceof Error ? error.stack : error
        }`,
      );
      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
      return { ok: false, status: 500 };
    }
  }

  /** Accept/reject invite: verify receiver, claim Redis record, notify sender. */
  async respondRoomInvite(
    client: Socket,
    server: Server,
    payload: { invite_id: string; accepted: boolean },
  ): Promise<RoomInviteSocketResult> {
    try {
      if (!client.data.user) {
        throw new UnauthorizedException('User not found!');
      }

      const actorId = String(client.data.user);
      const actorBlocked = await this.rejectIfBlocked(client, actorId);
      if (actorBlocked === 'blocked') {
        return { ok: false, status: 403 };
      }
      if (actorBlocked === 'missing') {
        await this.emitSocketMessage(client, 400, 'common.InvalidReceiverId');
        return { ok: false, status: 400 };
      }

      const inviteKey = this.inviteKey(payload.invite_id);
      const raw = await this.redisService.get(inviteKey);
      if (!raw) {
        await this.emitSocketMessage(client, 400, 'common.MatchInviteNotFound');
        return { ok: false, status: 400 };
      }

      const invite = this.parseInvite(raw);
      if (!invite) {
        await this.emitSocketMessage(client, 400, 'common.MatchInviteNotFound');
        return { ok: false, status: 400 };
      }

      if (String(invite.receiverId) !== actorId) {
        await this.emitSocketMessage(
          client,
          403,
          'common.CannotRespondMatchInvite',
          { code: 'ROOM_INVITE_FORBIDDEN' },
        );
        return { ok: false, status: 403 };
      }

      let receiver: FindByIdFullUserType;
      try {
        receiver = await this.userService.findByIdFullDoc(actorId, false);
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidReceiverId');
          return { ok: false, status: 400 };
        }
        throw error;
      }

      let senderLang = Language.ENGLISH;
      try {
        senderLang = await this.gameSettingService.getUserLang(
          String(invite.senderId),
        );
      } catch {
        senderLang = Language.ENGLISH;
      }

      const receiverDisplayName =
        (receiver.firstName ?? '') +
        (receiver.lastName ? ` ${receiver.lastName}` : '');
      const playerLabel =
        receiverDisplayName ||
        this.localService.translateByI18('common.APlayer', senderLang);

      const i18nKey = payload.accepted
        ? 'common.YourMatchInviteAccepted'
        : 'common.YourMatchInviteRejected';
      const status = payload.accepted ? 200 : 201;
      const senderMessage = {
        status,
        message: `${playerLabel} ${this.localService.translateByI18(i18nKey, senderLang)}`,
      };

      const claimedRaw = await this.redisService.getdel(inviteKey);
      const claimed = claimedRaw ? this.parseInvite(claimedRaw) : null;
      if (!claimed || String(claimed.receiverId) !== actorId) {
        await this.emitSocketMessage(client, 400, 'common.MatchInviteNotFound');
        return { ok: false, status: 400 };
      }

      server
        .to(this.socketService.getUserRoom(String(claimed.senderId)))
        .emit('message', senderMessage);

      return { ok: true, status };
    } catch (error: unknown) {
      this.logger.error(
        `respondRoomInvite failed userId=${client.data?.user} inviteId=${payload.invite_id}: ${
          error instanceof Error ? error.stack : error
        }`,
      );
      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
      return { ok: false, status: 500 };
    }
  }

  /** Blocked players cannot send or answer. The invite key is left untouched. */
  private async rejectIfBlocked(
    client: Socket,
    userId: string,
  ): Promise<'ok' | 'blocked' | 'missing'> {
    const status = await this.userService.findAccStatusById(userId);
    if (status === null) return 'missing';
    if (status !== UserAccStatus.BLOCKED) return 'ok';

    await this.emitSocketMessage(client, 403, 'common.AccountBlocked', {
      code: 'ACCOUNT_BLOCKED',
    });
    return 'blocked';
  }

  private parseInvite(raw: unknown): RoomInviteRedisRecord | null {
    try {
      const invite =
        typeof raw === 'string'
          ? (JSON.parse(raw) as RoomInviteRedisRecord)
          : (raw as RoomInviteRedisRecord);
      if (!invite?.receiverId || !invite?.senderId) return null;
      return invite;
    } catch {
      return null;
    }
  }

  /** Load equipped avatar/frame ids for the invite popup; defaults when no inventory. */
  private async findSenderInventoryEqp(senderId: string): Promise<{
    eqpAvatarFrame: number;
    eqpNameFrame: number;
    eqpAvatar: number;
  }> {
    try {
      const inv = await this.playerInvService.findByUserIdMongoDoc(senderId);
      return {
        eqpAvatarFrame: inv?.eqpAvatarFrame ?? 0,
        eqpNameFrame: inv?.eqpNameFrame ?? 0,
        eqpAvatar: inv?.eqpAvatar ?? 0,
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return { eqpAvatarFrame: 0, eqpNameFrame: 0, eqpAvatar: 0 };
      }
      throw error;
    }
  }

  /** Shape the room:invite:received event body for Unity. */
  private buildRoomInviteReceivedPayload(
    args: {
      inviteId: string;
      roomId: string;
      modeType: number;
      maxPlayers: number;
      hasPassword: boolean;
      senderPlayerId: string;
      firstName?: string | null;
      lastName?: string | null;
      rankText?: string | null;
      rankId?: number | null;
      level?: number | null;
      picture?: string | null;
      eqpAvatarFrame?: number;
      eqpNameFrame?: number;
      eqpAvatar?: number;
    },
    lang: Language,
  ) {
    return {
      invite: {
        id: args.inviteId,
        room_id: args.roomId,
        mode_type: args.modeType,
        max_players: args.maxPlayers,
        has_password: args.hasPassword,
        sender: {
          id: args.senderPlayerId,
          first_name: args.firstName ?? null,
          last_name: args.lastName ?? null,
          equipped_avatarFrame: args.eqpAvatarFrame ?? 0,
          equipped_nameFrame: args.eqpNameFrame ?? 0,
          rank_text: args.rankText ?? null,
          rank_id: args.rankId ?? null,
          level: args.level ?? null,
          avatar_id: args.eqpAvatar ?? 0,
          picture: args.picture ?? null,
        },
      },
      message: this.localService.translateByI18(
        'common.MatchInviteReceived',
        lang,
      ),
    };
  }
}
