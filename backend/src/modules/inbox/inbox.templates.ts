import { InboxMessageType } from './types/inbox.types';

export interface InboxTemplateDef {
  /** Variables the title/body use (besides `text`). */
  vars: readonly string[];
  /** The body is the source's own `{ en, ar }` text. */
  text?: true;
}

/**
 * Templates per type and variant; copy lives in `i18n/{en,ar}/inbox.json`
 * under `<type>.<variant>.title|body`. English is the UI 2 Inbox draft copy
 * (NT-019 from the Notifications Copy sheet); the Copy rows are still open
 * (UIX-296). A type with no entry here cannot be written yet.
 */
export const INBOX_TEMPLATES: Readonly<
  Partial<Record<InboxMessageType, Readonly<Record<string, InboxTemplateDef>>>>
> = {
  [InboxMessageType.RECEIPT]: {
    rg_pack: { vars: [] },
    battle_pass_premium: { vars: [] },
    member_car: { vars: ['car_name', 'kit_count'] },
  },
  [InboxMessageType.SUBSCRIPTION_RENEWAL]: {
    vault: { vars: ['plan_name'] },
  },
  [InboxMessageType.SUBSCRIPTION_LAPSE]: {
    default: { vars: ['plan_name'] },
  },
  [InboxMessageType.AUCTION_RESULT]: {
    won: { vars: ['plate_no'] },
  },
  [InboxMessageType.AUCTION_REFUND]: {
    default: { vars: ['plate_no'] },
  },
  [InboxMessageType.TREASURY_STATEMENT]: {
    default: { vars: ['season_no'], text: true },
  },
  [InboxMessageType.SUPPORT_REPLY]: {
    default: { vars: ['ticket_no'], text: true },
  },
  [InboxMessageType.SEASON_RESULTS]: {
    default: { vars: ['season_no'] },
  },
  [InboxMessageType.ADMIN_NOTICE]: {
    default: { vars: [], text: true },
  },
};

export const DEFAULT_TEMPLATE = 'default';

export function inboxTemplate(
  type: InboxMessageType,
  variant: string,
): InboxTemplateDef | undefined {
  return INBOX_TEMPLATES[type]?.[variant];
}

export const inboxTemplateKey = (
  type: InboxMessageType,
  variant: string,
  part: 'title' | 'body',
) => `inbox.${type}.${variant}.${part}`;
