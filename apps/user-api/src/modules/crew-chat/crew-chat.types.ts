import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import {
  CrewChatEvent,
  CrewChatKind,
} from './schemas/crew-chat-message.schema';

/** One Crew Chat message as a member sees it. */
export type CrewChatMessageView = {
  id: string;
  kind: CrewChatKind;
  /** Filtered text; null for an old sticker message. */
  text: string | null;
  /**
   * Old rows only: Stickers were removed from Crew Chat (Chat System #3, #14),
   * but messages sent before stay readable until they expire (30 days).
   */
  sticker: string | null;
  /**
   * System lines only (kind `system`, no sender): the event and its words,
   * e.g. `crew_renamed` + `{ name }`; `text` holds the English line.
   */
  event?: CrewChatEvent;
  vars?: Record<string, string>;
  createdAt: string;
  isMe: boolean;
  /** Null when the sender's account was deleted. */
  sender: {
    id: string;
    first_name: string;
    avatar_id: number;
    /** The equipped photo / photo frame (PHO-S01 / PFR-S01 when empty). */
    photo_id: number;
    photo_frame_id: number;
    /** The equipped photo frame (the shared avatar slot: photo + frame). */
    equipped_avatarFrame?: number | string | null;
    /** Current role; null when the sender is no longer in the Crew. */
    role: CrewRole | null;
  } | null;
};

export type CrewChatHistory = {
  messages: CrewChatMessageView[];
  hasMore: boolean;
  retentionDays: number;
};

export type CrewChatSendCode =
  'NOT_IN_CREW' | 'EMPTY' | 'TOO_LONG' | 'NO_STICKERS' | 'RATE_LIMITED';

export type CrewChatSendAck =
  | { ok: true; clientId: string | null; message: CrewChatMessageView }
  | {
      ok: false;
      clientId: string | null;
      code: CrewChatSendCode;
      message: string;
    };
