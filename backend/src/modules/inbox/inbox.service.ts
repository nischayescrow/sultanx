import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  forwardRef,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { riyadhDateText } from '@/modules/clock/clock.util';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { LocalizationService } from '@/modules/localization/localization.service';
import { SocketService } from '@/modules/socket/socket.service';
import {
  InboxMessageRepository,
  type InboxMessageRow,
} from './repositories/inbox-message.repository';
import {
  DEFAULT_TEMPLATE,
  inboxTemplate,
  inboxTemplateKey,
  TREASURY_HOTFIX,
  treasuryHotfix,
} from './inbox.templates';
import {
  INBOX_RETENTION_DAYS,
  INBOX_TYPES,
  INBOX_UNREAD_EVENT,
  InboxMessageType,
  InboxRetention,
  type InboxMessageView,
  type InboxText,
  type InboxWriteInput,
} from './types/inbox.types';

const DAY_MS = 24 * 60 * 60 * 1000;
const VAR_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_VARS = 20;
const MAX_VAR_CHARS = 200;
const MAX_TEXT_CHARS = 2_000;
/** BF53: an ISO time stored in a var (`2026-12-10T11:55:42.522Z`). */
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;
const SOURCE_REF = /^[A-Za-z0-9:_.#-]{1,128}$/;
/** Deep link router routes (Architecture): sultanx://{target}. */
const DEEPLINK = /^sultanx:\/\/[a-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/;
export const INBOX_PAGE_DEFAULT = 20;
export const INBOX_PAGE_MAX = 50;

/** `{ en }` or `{ en, ar }`; `ar` may be null or missing (Phase 1). */
const isText = (v: unknown): v is InboxText => {
  if (!v || typeof v !== 'object') return false;
  const t = v as Partial<InboxText>;
  return (
    typeof t.en === 'string' &&
    (t.ar === undefined || t.ar === null || typeof t.ar === 'string') &&
    Object.keys(v).every((k) => k === 'en' || k === 'ar')
  );
};

const textOk = (v: InboxText, max: number) =>
  [v.en, ...(v.ar ? [v.ar] : [])].every(
    (s) => s.trim().length > 0 && s.length <= max,
  );

/** The text in `lang`; Arabic falls back to English until it is filled. */
const textIn = (v: InboxText, lang: Language) =>
  lang === Language.ARABIC && v.ar?.trim() ? v.ar : v.en;

/**
 * Template a row is shown with. BF61 A2-I3: Treasury Statements stored
 * before the hotfix variant (emergency, or season 0) read "Treasury
 * Statement" with no season, like new ones.
 */
function viewVariant(row: InboxMessageRow): string {
  const variant = row.template ?? DEFAULT_TEMPLATE;
  if (
    row.type === InboxMessageType.TREASURY_STATEMENT &&
    variant === DEFAULT_TEMPLATE &&
    treasuryHotfix(row.vars?.emergency, row.vars?.season_no)
  ) {
    return TREASURY_HOTFIX;
  }
  return variant;
}

function invalid(message: string): never {
  throw new BadRequestException({ message, code: 'INBOX_INVALID' });
}

/**
 * In-game Inbox (Notifications R16–R20, P7.18). `write` is the idempotent
 * writer every transactional send calls; one message per
 * (user, type, source_ref). Unread count is pushed on `inbox:unread`.
 */
@Injectable()
export class InboxService {
  private readonly logger = new Logger(InboxService.name);

  constructor(
    private readonly repo: InboxMessageRepository,
    private readonly clock: ClockService,
    private readonly localization: LocalizationService,
    @Inject(forwardRef(() => SocketService))
    private readonly socket: SocketService,
  ) {}

  /** Stores the message once; a retry of the same source event returns the first. */
  async write(
    input: InboxWriteInput,
  ): Promise<{ id: string; created: boolean }> {
    const def = INBOX_TYPES[input.type];
    if (!def) invalid(`unknown inbox type "${String(input.type)}"`);
    if (!Types.ObjectId.isValid(input.userId)) invalid('bad userId');
    if (!SOURCE_REF.test(input.sourceRef ?? '')) invalid('bad source_ref');

    const variant = input.template ?? DEFAULT_TEMPLATE;
    const template = inboxTemplate(input.type, variant);
    if (!template) {
      invalid(`no "${variant}" template for ${input.type} yet (copy UIX-296)`);
    }

    const vars = input.vars ?? {};
    const names = Object.keys(vars);
    if (names.length > MAX_VARS) invalid('too many vars');
    for (const name of names) {
      if (!VAR_NAME.test(name) || name === 'text') invalid(`bad var "${name}"`);
      const v = vars[name];
      const ok =
        v === null ||
        typeof v === 'boolean' ||
        (typeof v === 'number' && Number.isFinite(v)) ||
        (typeof v === 'string' && v.length <= MAX_VAR_CHARS) ||
        (isText(v) && textOk(v, MAX_VAR_CHARS));
      if (!ok) invalid(`bad value for var "${name}"`);
    }
    const missing = template.vars.filter((n) => !(n in vars));
    if (missing.length) invalid(`missing vars: ${missing.join(', ')}`);

    let text: InboxText | null = null;
    if (template.text) {
      if (!isText(input.text) || !textOk(input.text, MAX_TEXT_CHARS)) {
        invalid(`${input.type} needs text { en, ar? }`);
      }
      text = { en: input.text.en, ar: input.text.ar?.trim() || null };
    }

    const deeplink =
      input.deeplink === undefined ? def.deeplink : input.deeplink;
    if (
      deeplink !== null &&
      (!DEEPLINK.test(deeplink) || deeplink.length > 200)
    ) {
      invalid('deeplink must be a sultanx:// route');
    }

    const now = this.clock.now();
    const { row, created } = await this.repo.insertOnce({
      userId: new Types.ObjectId(input.userId),
      type: input.type,
      dedupeKey: `${input.type}:${input.sourceRef}`,
      template: variant,
      category: def.category,
      nt: def.nt,
      vars,
      text,
      deeplink,
      retention: def.retention,
      readAt: null,
      createdAt: now,
      expiresAt:
        def.retention === InboxRetention.DAYS_90
          ? new Date(now.getTime() + INBOX_RETENTION_DAYS * DAY_MS)
          : null,
    });
    if (created) await this.pushUnread(input.userId);
    return { id: String(row._id), created };
  }

  /** Newest first; `cursor` is the last id of the previous page. */
  async list(
    userId: string,
    lang: Language,
    opts: { cursor?: string; limit?: number } = {},
  ): Promise<{
    data: InboxMessageView[];
    next_cursor: string | null;
    unread: number;
  }> {
    const limit = Math.min(
      Math.max(opts.limit ?? INBOX_PAGE_DEFAULT, 1),
      INBOX_PAGE_MAX,
    );
    const now = this.clock.now();
    const [rows, unread] = await Promise.all([
      this.repo.list(userId, now, { before: opts.cursor, limit: limit + 1 }),
      this.repo.countUnread(userId, now),
    ]);
    const page = rows.slice(0, limit);
    return {
      data: page.map((r) => this.view(r, lang)),
      next_cursor:
        rows.length > limit ? String(page[page.length - 1]._id) : null,
      unread,
    };
  }

  unreadCount(userId: string): Promise<number> {
    return this.repo.countUnread(userId, this.clock.now());
  }

  /** Marks the given ids (only the caller's own) or all messages read. */
  async markRead(
    userId: string,
    target: { ids?: string[]; all?: boolean },
  ): Promise<{ updated: number; unread: number }> {
    const hasIds = Array.isArray(target.ids) && target.ids.length > 0;
    if (hasIds === (target.all === true)) {
      invalid('send either ids or all: true');
    }
    const updated = await this.repo.markRead(
      userId,
      this.clock.now(),
      hasIds ? target.ids! : 'all',
    );
    const unread = await this.unreadCount(userId);
    if (updated > 0) this.emitUnread(userId, unread);
    return { updated, unread };
  }

  /** Account purge step: the account's life is over, so are its receipts. */
  deleteByUserId(userId: string): Promise<number> {
    return this.repo.deleteByUserId(userId);
  }

  /** Title/body in `lang`; a key missing from ar/inbox.json falls back to English. */
  view(row: InboxMessageRow, lang: Language): InboxMessageView {
    const variant = viewVariant(row);
    const args: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row.vars ?? {})) {
      args[k] = isText(v) ? textIn(v, lang) : v;
      // BF53 · TC-896: a `*_date` var stored as an ISO time (lapse notices
      // written before BF53) reads as a date in the text ("10 Dec 2026").
      if (
        /(^|_)date$/.test(k) &&
        typeof v === 'string' &&
        ISO_TIME.test(v) &&
        !Number.isNaN(Date.parse(v))
      ) {
        args[k] = riyadhDateText(new Date(v));
      }
    }
    if (row.text) args.text = textIn(row.text, lang);
    const t = (part: 'title' | 'body') =>
      this.localization.translateByI18(
        inboxTemplateKey(row.type, variant, part),
        lang,
        args,
      );
    return {
      id: String(row._id),
      type: row.type,
      category: row.category,
      nt: row.nt,
      title: t('title'),
      body: t('body'),
      vars: row.vars ?? {},
      deeplink: row.deeplink,
      read: row.readAt !== null,
      retention: row.retention,
      created_at: row.createdAt.toISOString(),
      expires_at: row.expiresAt ? row.expiresAt.toISOString() : null,
    };
  }

  private async pushUnread(userId: string): Promise<void> {
    try {
      this.emitUnread(userId, await this.unreadCount(userId));
    } catch (err) {
      // Best-effort: the stored message is the source of truth.
      this.logger.warn(
        `inbox unread push failed user=${userId}: ${String(err)}`,
      );
    }
  }

  private emitUnread(userId: string, unread: number): void {
    try {
      this.socket.emitToUser(userId, INBOX_UNREAD_EVENT, { unread });
    } catch (err) {
      this.logger.warn(
        `inbox unread emit failed user=${userId}: ${String(err)}`,
      );
    }
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.repo.findForExport(userId);
  }
}
