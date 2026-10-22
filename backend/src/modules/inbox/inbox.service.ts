import { Injectable } from '@nestjs/common';
import { isValidObjectId, Types } from 'mongoose';
import {
  INBOX_RETENTION_DAYS,
  InboxCategory,
  InboxMessageType,
  InboxRetention,
} from '../game-config/driftgame/inbox/types/inbox.types';
import { SendAdminNoticeDto } from './dto/inbox.dto';
import { InboxRepository } from './repositories/inbox.repository';

const DAY_MS = 86_400_000;

/**
 * Admin side of DriftGame's Inbox (`inbox_messages`). Rows are written the
 * way DriftGame's InboxService.write builds an `admin_notice`: system
 * category, no NT, 90-day retention, body = the AR/EN text under the fixed
 * title "A note from the Sultan X team". The badge updates on the player's
 * next Inbox fetch (DriftGame pushes the live count only for its own writes).
 */
@Injectable()
export class InboxService {
  constructor(private readonly repo: InboxRepository) {}

  async sendAdminNotice(dto: SendAdminNoticeDto) {
    const now = new Date();
    // One id per send: the same notice never lands twice for a player.
    const sourceRef = `notice:${new Types.ObjectId().toHexString()}`;
    let sent = 0;
    for (const userId of dto.userIds) {
      const created = await this.repo.insertOnce({
        userId: new Types.ObjectId(userId),
        type: InboxMessageType.ADMIN_NOTICE,
        dedupeKey: `${InboxMessageType.ADMIN_NOTICE}:${sourceRef}`,
        template: 'default',
        category: InboxCategory.SYSTEM,
        nt: null,
        vars: {},
        text: { en: dto.text.en.trim(), ar: dto.text.ar.trim() },
        deeplink: dto.deeplink ?? null,
        retention: InboxRetention.DAYS_90,
        readAt: null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + INBOX_RETENTION_DAYS * DAY_MS),
      });
      if (created) sent++;
    }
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
        text: row.text,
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
