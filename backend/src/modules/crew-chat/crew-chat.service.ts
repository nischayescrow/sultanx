import {
  BadRequestException,
  Inject,
  Injectable,
  forwardRef,
} from '@nestjs/common';
import { CrewChatRepository } from './repositories/crew-chat.repository';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { PlayerBlockService } from '../player-block/player-block.service';
import { UserService } from '../user/user.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { SocketService } from '../socket/socket.service';
import { RemoteConfigService } from '../config/config.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { MongoEntity } from '@/types/common.type';
import {
  CREW_CHAT_RETENTION_DAYS,
  CrewChatKind,
  CrewChatMessage,
} from './schemas/crew-chat-message.schema';
import {
  CREW_CHAT_EMOJI_ID,
  CREW_CHAT_MAX_LENGTH,
  CrewChatSendDto,
} from './dto/crew-chat.dto';
import {
  CrewChatHistory,
  CrewChatMessageView,
  CrewChatSendAck,
  CrewChatSendCode,
} from './crew-chat.types';
import { chatWordFilter } from './filter/chat-filter';
import { UserWithEqpInvDocType } from '../user/types/user.type';
import { Language } from '../game-setting/schemas/game-setting.schema';

/** Chat System R7 and R14: one message or sticker per 2 s per player. */
export const CREW_CHAT_RATE_MS = 2000;
const HISTORY_PAGE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

const SEND_ERROR_KEY: Record<CrewChatSendCode, string> = {
  NOT_IN_CREW: 'common.NotInCrew',
  EMPTY: 'common.CrewChatEmpty',
  TOO_LONG: 'common.CrewChatTooLong',
  STICKER_NOT_EQUIPPED: 'common.CrewChatStickerNotEquipped',
  RATE_LIMITED: 'common.CrewChatTooFast',
};

/**
 * Crew Chat (Chat System R6–R9, R14–R16, R20): stored and filtered on the
 * game server. Send → filter → store → deliver to members, never to a
 * member in a Block with the sender (either way).
 */
@Injectable()
export class CrewChatService {
  constructor(
    private readonly repo: CrewChatRepository,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMembers: CrewMemberService,
    private readonly blocks: PlayerBlockService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    private readonly localization: LocalizationService,
    @Inject(forwardRef(() => RedisService))
    private readonly redis: RedisService,
    @Inject(forwardRef(() => SocketService))
    private readonly sockets: SocketService,
    private readonly config: RemoteConfigService,
  ) {}

  async send(userId: string, dto: CrewChatSendDto): Promise<CrewChatSendAck> {
    const clientId = dto.clientId ?? null;
    const fail = async (code: CrewChatSendCode): Promise<CrewChatSendAck> => {
      const lang = await this.gameSettings.getUserLang(userId);
      return {
        ok: false,
        clientId,
        code,
        message: this.localization.translateByI18(SEND_ERROR_KEY[code], lang),
      };
    };

    const membership = await this.crewMembers.findByUserId(userId);
    if (!membership) return fail('NOT_IN_CREW');
    const crewId = String(membership.crewId);

    const text = dto.text?.trim() ?? '';
    const sticker = dto.sticker ?? null;
    if ((text === '') === (sticker === null)) return fail('EMPTY');
    if ([...text].length > CREW_CHAT_MAX_LENGTH) return fail('TOO_LONG');
    if (
      sticker &&
      !CREW_CHAT_EMOJI_ID.test(sticker) &&
      !(await this.equippedStickers(userId)).includes(sticker)
    ) {
      return fail('STICKER_NOT_EQUIPPED');
    }

    const allowed = await this.redis.tryLock(
      `crew_chat:rate:${userId}`,
      String(Date.now()),
      CREW_CHAT_RATE_MS,
    );
    if (!allowed) return fail('RATE_LIMITED');

    const filtered = sticker
      ? null
      : chatWordFilter(await this.config.get('chat_filter')).filterChatText(
          text,
        );
    const saved = await this.repo.insert({
      crewId,
      userId,
      kind: sticker ? CrewChatKind.STICKER : CrewChatKind.TEXT,
      text: filtered?.text ?? null,
      sticker,
      masked: filtered?.masked ?? false,
    });
    if (filtered?.masked) {
      await this.repo.insertOriginal(String(saved._id), crewId, userId, text);
    }

    const lang = await this.gameSettings.getUserLang(userId);
    const sender = await this.senders([userId], lang);
    const roleByUser = new Map([[userId, membership.role]]);
    await this.deliver(crewId, userId, saved, sender, roleByUser);

    return {
      ok: true,
      clientId,
      message: this.toView(saved, userId, sender, roleByUser),
    };
  }

  /** Last 30 days, newest first, without anyone in a Block with the viewer. */
  async history(
    userId: string,
    before?: string,
    limit = HISTORY_PAGE,
  ): Promise<{ data: CrewChatHistory }> {
    const crewId = await this.crewMembers.findCrewIdByUserId(userId);
    if (!crewId) {
      const lang = await this.gameSettings.getUserLang(userId);
      throw new BadRequestException(
        this.localization.translateByI18('common.NotInCrew', lang),
      );
    }

    const now = new Date();
    const hidden = await this.blockedEitherWay(userId);
    const page = await this.repo.findPage({
      crewId,
      since: new Date(now.getTime() - CREW_CHAT_RETENTION_DAYS * DAY_MS),
      before: before ? new Date(before) : now,
      hideUserIds: [...hidden],
      limit: limit + 1,
    });
    const hasMore = page.length > limit;
    const rows = page.slice(0, limit);

    const senderIds = [
      ...new Set(rows.flatMap((r) => (r.userId ? [String(r.userId)] : []))),
    ];
    const lang = await this.gameSettings.getUserLang(userId);
    const [profiles, memberships] = await Promise.all([
      this.senders(senderIds, lang),
      this.crewMembers.findByUserIds(senderIds),
    ]);
    const roleByUser = new Map(
      memberships
        .filter((m) => String(m.crewId) === crewId)
        .map((m) => [String(m.userId), m.role]),
    );

    return {
      data: {
        messages: rows.map((r) => this.toView(r, userId, profiles, roleByUser)),
        hasMore,
        retentionDays: CREW_CHAT_RETENTION_DAYS,
      },
    };
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.repo.deleteByCrewId(crewId);
  }

  /**
   * Account deletion: the player's chat text and kept originals are deleted
   * (OI-019, Legal Rule 3).
   */
  async purgeUser(userId: string): Promise<void> {
    await this.repo.deleteByUserId(userId);
  }

  /**
   * Stickers on the player's 6-slot wheel (Chat System R11, R14). The wheel
   * is a Garage item set that is not stored yet (Garage, STK roster open),
   * so no sticker can be sent until it is.
   */
  equippedStickers(userId: string): Promise<string[]> {
    void userId;
    return Promise.resolve([]);
  }

  private async deliver(
    crewId: string,
    senderId: string,
    saved: MongoEntity<CrewChatMessage>,
    sender: Map<string, UserWithEqpInvDocType>,
    roleByUser: Map<string, CrewRole>,
  ): Promise<void> {
    const [memberIds, hidden] = await Promise.all([
      this.crewMembers.listMemberUserIds(crewId),
      this.blockedEitherWay(senderId),
    ]);
    for (const memberId of memberIds) {
      if (memberId === senderId || hidden.has(memberId)) continue;
      this.sockets.emitToUser(
        memberId,
        'crew:chat:message',
        this.toView(saved, memberId, sender, roleByUser),
      );
    }
  }

  /** Players this user blocked, and players who blocked this user (R16). */
  private async blockedEitherWay(userId: string): Promise<Set<string>> {
    const [blocked, blockers] = await Promise.all([
      this.blocks.listBlocked(userId),
      this.blocks.listBlockers(userId),
    ]);
    return new Set([...blocked, ...blockers]);
  }

  private async senders(
    userIds: string[],
    lang: Language,
  ): Promise<Map<string, UserWithEqpInvDocType>> {
    return this.users.getProfilesByMongoUserId(userIds, lang);
  }

  private toView(
    row: MongoEntity<CrewChatMessage>,
    viewerId: string,
    profiles: Map<string, UserWithEqpInvDocType>,
    roleByUser: Map<string, CrewRole>,
  ): CrewChatMessageView {
    const senderId = row.userId ? String(row.userId) : null;
    const profile = senderId ? profiles.get(senderId) : undefined;
    return {
      id: String(row._id),
      kind: row.kind,
      text: row.text,
      sticker: row.sticker,
      createdAt: new Date(row.createdAt ?? Date.now()).toISOString(),
      isMe: senderId === viewerId,
      sender: profile
        ? {
            id: profile.id,
            first_name: profile.first_name,
            avatar_id: profile.avatar_id,
            role: roleByUser.get(senderId as string) ?? null,
          }
        : null,
    };
  }
}
