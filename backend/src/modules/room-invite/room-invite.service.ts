import {
  forwardRef,
  Inject,
  Injectable,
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
import { MongoEntity } from '@/types/common.type';
import { FindByIdFullUserType } from '../user/types/user.type';
import { User } from '../user/schemas/user.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  RoomInviteRedisRecord,
  RoomInviteSocketResult,
} from './types/room-invite.type';

const ROOM_INVITE_TTL_SECONDS = 5 * 60;
const ROOM_INVITE_KEY_PREFIX = 'roomInvite:';

@Injectable()
export class RoomInviteService {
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
  ) {}

  /** Redis key for a short-lived room invite payload. */
  private inviteKey(inviteId: string): string {
    return `${ROOM_INVITE_KEY_PREFIX}${inviteId}`;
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

      let receiver: MongoEntity<User> | null = null;
      const receivedPlayerId = payload.receiver_id;

      try {
        receiver = await this.userService.findUserByPlayerId(receivedPlayerId, {
          _id: 1,
        });
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Receiver id!',
          });
          return { ok: false, status: 400 };
        }
        throw error;
      }

      if (!receiver) {
        client.emit('message', {
          status: 400,
          message: 'Receiver do not found!',
        });
        return { ok: false, status: 400 };
      }

      if (String(receiver._id) === String(client.data.user)) {
        client.emit('message', {
          status: 400,
          message: 'User can not send invitation himself!',
        });
        return { ok: false, status: 400 };
      }

      const receiverId = String(receiver._id);
      const receiverDelivery =
        await this.socketService.inspectReceiverDeliveryState(
          server,
          receiverId,
        );

      if (receiverDelivery.socketsInRoom <= 0) {
        client.emit('message', {
          status: 400,
          code: 'RECEIVER_OFFLINE',
          message: this.localService.translateByI18(
            'common.ReceiverNotOnline',
            await this.gameSettingService.getUserLang(String(client.data.user)),
          ),
        });
        return { ok: false, status: 400 };
      }

      const receiverLang = await this.gameSettingService.getUserLang(
        receiverId,
      );

      let sender: FindByIdFullUserType | null = null;
      try {
        sender = await this.userService.findByIdFullDoc(
          String(client.data.user),
          false,
          receiverLang,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Sender id!',
          });
          return { ok: false, status: 400 };
        }
        throw error;
      }

      if (!sender?._id) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Sender id!',
        });
        return { ok: false, status: 400 };
      }

      const senderId = String(sender._id);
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
      const receivedEvent = this.buildRoomInviteReceivedPayload({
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
      });

      const receiverRoom = this.socketService.getUserRoom(receiverId);
      server.to(receiverRoom).emit('room:invite:received', receivedEvent);

      client.emit('message', {
        status: 200,
        message: 'Match invitation sent successfully',
      });

      return { ok: true, status: 200 };
    } catch (error: any) {
      console.log(error);
      client.emit('message', {
        status: 500,
        message: 'Something went wrong!',
      });
      return { ok: false, status: 500 };
    }
  }

  /** Accept/reject invite: verify receiver, delete Redis record, notify sender. */
  async respondRoomInvite(
    client: Socket,
    server: Server,
    payload: { invite_id: string; accepted: boolean },
  ): Promise<RoomInviteSocketResult> {
    try {
      if (!client.data.user) {
        throw new UnauthorizedException('User not found!');
      }

      const raw = await this.redisService.get(this.inviteKey(payload.invite_id));
      if (!raw) {
        client.emit('message', {
          status: 400,
          message: 'Match invitation not found or expired!',
        });
        return { ok: false, status: 400 };
      }

      let invite: RoomInviteRedisRecord;
      try {
        invite =
          typeof raw === 'string'
            ? (JSON.parse(raw) as RoomInviteRedisRecord)
            : (raw as RoomInviteRedisRecord);
      } catch {
        client.emit('message', {
          status: 400,
          message: 'Match invitation not found or expired!',
        });
        return { ok: false, status: 400 };
      }

      if (String(invite.receiverId) !== String(client.data.user)) {
        client.emit('message', {
          status: 403,
          code: 'ROOM_INVITE_FORBIDDEN',
          message: 'You cannot respond to this match invitation.',
        });
        return { ok: false, status: 403 };
      }

      await this.redisService.del(this.inviteKey(payload.invite_id));

      let receiver: FindByIdFullUserType;
      try {
        receiver = await this.userService.findByIdFullDoc(
          String(client.data.user),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Receiver id!',
          });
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

      const i18nKey = payload.accepted
        ? 'common.YourMatchInviteAccepted'
        : 'common.YourMatchInviteRejected';
      const status = payload.accepted ? 200 : 201;

      server.to(this.socketService.getUserRoom(String(invite.senderId))).emit(
        'message',
        {
          status,
          message: `${receiverDisplayName || 'A player'} ${this.localService.translateByI18(i18nKey, senderLang)}`,
        },
      );

      return { ok: true, status };
    } catch (error: any) {
      console.log(error);
      client.emit('message', {
        status: 500,
        message: 'Something went wrong!',
      });
      return { ok: false, status: 500 };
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
  private buildRoomInviteReceivedPayload(args: {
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
  }) {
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
      message: 'You have recevied the Match Invitation',
    };
  }
}
