import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewChatKind } from './schemas/crew-chat-message.schema';

/** One Crew Chat message as a member sees it. */
export type CrewChatMessageView = {
  id: string;
  kind: CrewChatKind;
  /** Filtered text; null for a sticker. */
  text: string | null;
  sticker: string | null;
  createdAt: string;
  isMe: boolean;
  /** Null when the sender's account was deleted. */
  sender: {
    id: string;
    first_name: string;
    avatar_id: number;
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
  | 'NOT_IN_CREW'
  | 'EMPTY'
  | 'TOO_LONG'
  | 'STICKER_NOT_EQUIPPED'
  | 'RATE_LIMITED';

export type CrewChatSendAck =
  | { ok: true; clientId: string | null; message: CrewChatMessageView }
  | {
      ok: false;
      clientId: string | null;
      code: CrewChatSendCode;
      message: string;
    };
