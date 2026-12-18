import { Injectable } from '@nestjs/common';
import { isValidObjectId, Types } from 'mongoose';
import {
  INBOX_RETENTION_DAYS,
  InboxCategory,
  InboxMessageType,
  InboxRetention,
} from '../game-config/driftgame/inbox/types/inbox.types';
import { AuditService } from '@/modules/audit/audit.service';
import { SendAdminNoticeDto } from './dto/inbox.dto';
import { InboxRepository } from './repositories/inbox.repository';
import { INBOX_TEXT_EN } from '@/modules/game-config/driftgame/inbox/inbox-text.en';

/** DriftGame's `DEFAULT_TEMPLATE` (inbox.templates.ts). */
const DEFAULT_TEMPLATE = 'default';

/** English of a stored var: plain values as they are, localized text as its `en`. */
function varText(value: unknown): string {
  if (value && typeof value === 'object' && 'en' in value) {
    return varText((value as { en: unknown }).en);
  }
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

/**
 * SX-75: the English title and body the Captain reads, from DriftGame's
 * Inbox template (`i18n/en/inbox.json`, copied by `npm run config:sync`) and
 * the row's vars. Null when the template has no text (an admin notice keeps
 * its own `text`).
 */
export function inboxTextEn(row: {
  type: string;
  template?: string | null;
  vars?: Record<string, unknown> | null;
  text?: { en?: string | null } | null;
}): { title: string | null; body: string | null } {
  const tpl = INBOX_TEXT_EN[row.type]?.[row.template ?? DEFAULT_TEMPLATE];
  const args: Record<string, string> = {};
  for (const [k, v] of Object.entries(row.vars ?? {})) args[k] = varText(v);
  if (row.text?.en) args.text = row.text.en;
  const fill = (s?: string) =>
    s ? s.replace(/\{(\w+)\}/g, (m: string, k: string) => args[k] ?? m) : null;
  return { title: fill(tpl?.title), body: fill(tpl?.body) };
}

const DAY_MS = 86_400_000;

/**
 * Admin side of DriftGame's Inbox (`inbox_messages`). Rows are written the
 * way DriftGame's InboxService.write builds an `admin_notice`: system
 * category, no NT, 90-day retention. NEW-13: the `titled` variant, title =
 * `vars.title {en, ar}` from the staff, body = the AR/EN text, no deeplink
 * (DriftGame inbox.templates `admin_notice.titled`). The badge updates on the player's
 * next Inbox fetch (DriftGame pushes the live count only for its own writes).
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly repo: InboxRepository,
    private readonly audit: AuditService,
  ) {}

  async sendAdminNotice(dto: SendAdminNoticeDto) {
    const now = new Date();
    // One id per send: the same notice never lands twice for a player.
    const sourceRef = `notice:${new Types.ObjectId().toHexString()}`;
    const title = { en: dto.title.en.trim(), ar: dto.title.ar.trim() };
    const text = { en: dto.text.en.trim(), ar: dto.text.ar.trim() };
    let sent = 0;
    for (const userId of dto.userIds) {
      const created = await this.repo.insertOnce({
        userId: new Types.ObjectId(userId),
        type: InboxMessageType.ADMIN_NOTICE,
        dedupeKey: `${InboxMessageType.ADMIN_NOTICE}:${sourceRef}`,
        template: 'titled',
        category: InboxCategory.SYSTEM,
        nt: null,
        vars: { title },
        text,
        deeplink: null,
        retention: InboxRetention.DAYS_90,
        readAt: null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + INBOX_RETENTION_DAYS * DAY_MS),
      });
      if (created) sent++;
    }
    // ADM-39: one row per send (player ids are kept, as the request body was).
    await this.audit.record({
      target: `inbox_notice:${sourceRef.slice('notice:'.length)}`,
      before: null,
      after: { title, text, userIds: dto.userIds, sent },
      reason: dto.reason.trim(),
    });
    return {
      message: `Notice sent to ${sent} player${sent === 1 ? '' : 's'}`,
      data: { sent, sourceRef },
    };
  }

  async findForUser(userId: string) {
    if (!isValidObjectId(userId)) return { data: [] };
    const rows = await this.repo.listForUser(userId, 100);
    return {
      data: rows.map((row) => ({
        id: String(row._id),
        type: row.type,
        category: row.category,
        nt: row.nt,
        template: row.template ?? null,
        text: row.text,
        // SX-75: what the Captain reads (templated rows have no `text`).
        ...inboxTextEn(row),
        vars: row.vars,
        deeplink: row.deeplink,
        retention: row.retention,
        readAt: row.readAt,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
      })),
    };
  }

  /** Same step as DriftGame's account purge. */
  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    if (!isValidObjectId(userId)) return { status: false };
    await this.repo.deleteByUserId(userId);
    return { status: true };
  }
}
