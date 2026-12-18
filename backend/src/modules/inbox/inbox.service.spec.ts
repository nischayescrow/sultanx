import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import en from '@/i18n/en/inbox.json';
import ar from '@/i18n/ar/inbox.json';
import { InboxService } from './inbox.service';
import { INBOX_TEMPLATES } from './inbox.templates';
import type { InboxMessageRow } from './repositories/inbox-message.repository';
import type { InboxMessage } from './schemas/inbox-message.schema';
import {
  INBOX_TYPES,
  INBOX_UNREAD_EVENT,
  InboxMessageType,
  InboxRetention,
} from './types/inbox.types';

const DAY = 24 * 60 * 60 * 1000;
const USER = new Types.ObjectId().toString();

/** Same semantics as InboxMessageRepository, in memory. */
class FakeRepo {
  rows: InboxMessageRow[] = [];
  private live(r: InboxMessageRow, now: Date) {
    return r.expiresAt === null || r.expiresAt > now;
  }
  insertOnce(doc: InboxMessage) {
    const hit = this.rows.find(
      (r) =>
        String(r.userId) === String(doc.userId) &&
        r.dedupeKey === doc.dedupeKey,
    );
    if (hit) return Promise.resolve({ row: hit, created: false });
    const row = { ...doc, _id: new Types.ObjectId() };
    this.rows.push(row);
    return Promise.resolve({ row, created: true });
  }
  list(userId: string, now: Date, opts: { before?: string; limit: number }) {
    return Promise.resolve(
      this.rows
        .filter((r) => String(r.userId) === userId && this.live(r, now))
        .filter((r) => !opts.before || String(r._id) < opts.before)
        .sort((a, b) => (String(a._id) < String(b._id) ? 1 : -1))
        .slice(0, opts.limit),
    );
  }
  countUnread(userId: string, now: Date) {
    return Promise.resolve(
      this.rows.filter(
        (r) =>
          String(r.userId) === userId && r.readAt === null && this.live(r, now),
      ).length,
    );
  }
  markRead(userId: string, now: Date, ids: string[] | 'all') {
    let n = 0;
    for (const r of this.rows) {
      if (
        String(r.userId) !== userId ||
        r.readAt !== null ||
        !this.live(r, now)
      )
        continue;
      if (ids !== 'all' && !ids.includes(String(r._id))) continue;
      r.readAt = now;
      n++;
    }
    return Promise.resolve(n);
  }
  deleteByUserId(userId: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => String(r.userId) !== userId);
    return Promise.resolve(before - this.rows.length);
  }
}

/** Reads en/inbox.json and fills `{var}`; Arabic falls back to English. */
const localization = {
  translateByI18: (
    key: string,
    _lang: Language,
    args: Record<string, unknown>,
  ) => {
    const template = key
      .replace(/^inbox\./, '')
      .split('.')
      .reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en);
    return String(template).replace(/\{(\w+)\}/g, (_, k: string) =>
      String(args[k]),
    );
  },
};

function setup() {
  const repo = new FakeRepo();
  const clock = new ClockService();
  const now = { value: new Date('2026-12-01T10:00:00Z') };
  jest.spyOn(clock, 'now').mockImplementation(() => now.value);
  const socket = { emitToUser: jest.fn() };
  const service = new InboxService(
    repo as never,
    clock,
    localization as never,
    socket as never,
  );
  return { repo, now, socket, service };
}

const receipt = (sourceRef = 'gp-order-1') => ({
  userId: USER,
  type: InboxMessageType.RECEIPT,
  sourceRef,
  template: 'rg_pack',
  vars: {
    credited_rg: 100,
    price: '$0.99',
    receipt_no: 'R-1',
    pack_name: 'Pouch of Gold',
    order_id: 'GPA.1',
  },
});
const support = (sourceRef = 'ticket-48213-r1') => ({
  userId: USER,
  type: InboxMessageType.SUPPORT_REPLY,
  sourceRef,
  vars: { ticket_no: '48213' },
  text: {
    en: 'We found your purchase and the item is now in your Garage.',
    ar: 'وجدنا عملية الشراء والعنصر الآن في المرآب.',
  },
  deeplink: 'sultanx://support/ticket/48213',
});

describe('InboxService.write (P7.18.2 idempotent writer)', () => {
  it('writes one message per source event and pushes the unread count once', async () => {
    const { repo, socket, service } = setup();
    const first = await service.write(receipt());
    const retry = await service.write(receipt());
    expect(first.created).toBe(true);
    expect(retry).toEqual({ id: first.id, created: false });
    expect(repo.rows).toHaveLength(1);
    expect(socket.emitToUser).toHaveBeenCalledTimes(1);
    expect(socket.emitToUser).toHaveBeenCalledWith(USER, INBOX_UNREAD_EVENT, {
      unread: 1,
    });
  });

  it('the same source id under another type is another message', async () => {
    const { repo, service } = setup();
    await service.write(receipt('x-1'));
    await service.write({ ...support('x-1') });
    expect(repo.rows).toHaveLength(2);
  });

  it('a socket failure never fails the write', async () => {
    const { socket, service } = setup();
    socket.emitToUser.mockImplementation(() => {
      throw new Error('socket down');
    });
    await expect(service.write(receipt())).resolves.toMatchObject({
      created: true,
    });
  });

  it.each([
    [
      'unknown template',
      { ...receipt(), template: 'car' },
      /no "car" template/,
    ],
    [
      // BF29: NT-026 has GDD copy now (every type has); its vars are required.
      'NT-026 crew digest without its vars',
      {
        ...receipt(),
        type: InboxMessageType.CREW_DIGEST,
        template: undefined,
      },
      /missing vars: crew_name, dp, name/,
    ],
    ['missing var', { ...support(), vars: {} }, /missing vars: ticket_no/],
    ['missing text', { ...support(), text: undefined }, /needs text/],
    [
      'blank English text',
      { ...support(), text: { en: ' ', ar: 'مرحبا' } },
      /needs text/,
    ],
    ['bad var name', { ...receipt(), vars: { 'Bad-Name': 1 } }, /bad var/],
    [
      'nested var',
      { ...receipt(), vars: { x: { a: 1 } as never } },
      /bad value/,
    ],
    [
      'web deep link',
      { ...support(), deeplink: 'https://evil.example' },
      /sultanx:\/\//,
    ],
    ['bad source ref', { ...receipt(), sourceRef: '' }, /source_ref/],
    ['bad user', { ...receipt(), userId: 'nope' }, /userId/],
  ])('rejects %s', async (_name, input, msg) => {
    const { service } = setup();
    await expect(service.write(input as never)).rejects.toMatchObject({
      response: { code: 'INBOX_INVALID', message: expect.stringMatching(msg) },
    });
  });
});

describe('Retention by class (P7.18.1, R19)', () => {
  it('maps receipts, Treasury Statements and the late-void messages to life, everything else to 90 d', () => {
    const life = Object.entries(INBOX_TYPES)
      .filter(([, d]) => d.retention === InboxRetention.LIFE)
      .map(([t]) => t)
      .sort();
    expect(life).toEqual(
      [
        InboxMessageType.AUCTION_REFUND,
        InboxMessageType.AUCTION_RESULT,
        InboxMessageType.MATCH_CORRECTED,
        InboxMessageType.MATCH_VOIDED,
        InboxMessageType.MEMBER_CAR,
        InboxMessageType.RECEIPT,
        InboxMessageType.REFUND,
        InboxMessageType.SUBSCRIPTION_RENEWAL,
        InboxMessageType.TREASURY_STATEMENT,
      ].sort(),
    );
  });

  it('a receipt is still there after 91 days; a support reply is gone', async () => {
    const { now, service } = setup();
    await service.write(receipt());
    await service.write(support());
    now.value = new Date(now.value.getTime() + 89 * DAY);
    expect((await service.list(USER, Language.ENGLISH)).data).toHaveLength(2);

    now.value = new Date(now.value.getTime() + 2 * DAY);
    const after = await service.list(USER, Language.ENGLISH);
    expect(after.data.map((m) => m.type)).toEqual([InboxMessageType.RECEIPT]);
    expect(after.unread).toBe(1);
  });

  it('stores expiresAt only for the 90-day class', async () => {
    const { repo, now, service } = setup();
    await service.write(receipt());
    await service.write(support());
    const [r, s] = repo.rows;
    expect(r.expiresAt).toBeNull();
    expect(s.expiresAt!.getTime() - now.value.getTime()).toBe(90 * DAY);
  });
});

describe('List, read state and templates (P7.18.4, P7.18.5)', () => {
  it('renders title/body from the template and keeps the raw vars', async () => {
    const { service } = setup();
    await service.write(support());
    await service.write(receipt());
    const { data, unread, next_cursor } = await service.list(
      USER,
      Language.ENGLISH,
    );
    expect(unread).toBe(2);
    expect(next_cursor).toBeNull();
    expect(data[0]).toMatchObject({
      type: InboxMessageType.RECEIPT,
      category: 'system',
      nt: 'NT-030',
      // BF49 TC-108: NT-030 "Purchase delivered · {item} is yours. Receipt {no}: {price}."
      title: 'Purchase delivered',
      body: 'Pouch of Gold is yours. Receipt GPA.1: $0.99.',
      vars: { credited_rg: 100, price: '$0.99', receipt_no: 'R-1' },
      deeplink: 'sultanx://inbox',
      read: false,
      retention: 'life',
      expires_at: null,
    });
    expect(data[1]).toMatchObject({
      title: 'Support replied · Ticket #48213',
      body: 'We found your purchase and the item is now in your Garage.',
      deeplink: 'sultanx://support/ticket/48213',
      retention: '90d',
    });
  });

  it('serves the source text in the session language', async () => {
    const { service } = setup();
    await service.write(support());
    const ar = await service.list(USER, Language.ARABIC);
    expect(ar.data[0].body).toBe('وجدنا عملية الشراء والعنصر الآن في المرآب.');
  });

  it('pages newest first with a cursor', async () => {
    const { service } = setup();
    for (let i = 0; i < 5; i++) await service.write(receipt(`order-${i}`));
    const p1 = await service.list(USER, Language.ENGLISH, { limit: 2 });
    const p2 = await service.list(USER, Language.ENGLISH, {
      limit: 2,
      cursor: p1.next_cursor!,
    });
    const p3 = await service.list(USER, Language.ENGLISH, {
      limit: 2,
      cursor: p2.next_cursor!,
    });
    expect(
      [...p1.data, ...p2.data, ...p3.data].map((m) => m.vars.receipt_no),
    ).toHaveLength(5);
    expect(p3.next_cursor).toBeNull();
    expect(p1.data[0].id > p1.data[1].id).toBe(true);
  });

  it('marks ids or all read and pushes the new unread count', async () => {
    const { socket, service } = setup();
    const a = await service.write(receipt('a'));
    await service.write(receipt('b'));
    await service.write(receipt('c'));
    socket.emitToUser.mockClear();

    await expect(service.markRead(USER, { ids: [a.id] })).resolves.toEqual({
      updated: 1,
      unread: 2,
    });
    expect(socket.emitToUser).toHaveBeenLastCalledWith(
      USER,
      INBOX_UNREAD_EVENT,
      { unread: 2 },
    );
    await expect(service.markRead(USER, { all: true })).resolves.toEqual({
      updated: 2,
      unread: 0,
    });
    socket.emitToUser.mockClear();
    await expect(service.markRead(USER, { all: true })).resolves.toEqual({
      updated: 0,
      unread: 0,
    });
    expect(socket.emitToUser).not.toHaveBeenCalled();
  });

  it('never marks another user’s message', async () => {
    const { service } = setup();
    const mine = await service.write(receipt());
    const other = new Types.ObjectId().toString();
    await expect(service.markRead(other, { ids: [mine.id] })).resolves.toEqual({
      updated: 0,
      unread: 0,
    });
    expect(await service.unreadCount(USER)).toBe(1);
  });

  it('needs exactly one of ids / all', async () => {
    const { service } = setup();
    for (const target of [{}, { ids: [] }, { ids: [USER], all: true }]) {
      await expect(service.markRead(USER, target)).rejects.toMatchObject({
        response: { code: 'INBOX_INVALID' },
      });
    }
  });
});

describe('BF34a NEW-13 admin notice with a staff title', () => {
  it('stores the title as a var and renders it per language; default keeps the fixed title', async () => {
    const { repo, service } = setup();
    const text = { en: 'Servers are back.', ar: 'عادت الخوادم.' };
    await service.write({
      userId: USER,
      type: InboxMessageType.ADMIN_NOTICE,
      sourceRef: 'notice-1',
      template: 'titled',
      vars: { title: { en: 'Maintenance over', ar: 'انتهت الصيانة' } },
      text,
    });
    await service.write({
      userId: USER,
      type: InboxMessageType.ADMIN_NOTICE,
      sourceRef: 'notice-2',
      text,
    });
    const [titled, plain] = repo.rows.map((r) =>
      service.view(r as never, Language.ENGLISH),
    );
    expect(titled).toMatchObject({
      title: 'Maintenance over',
      body: 'Servers are back.',
    });
    expect(plain).toMatchObject({ title: 'A note from the Sultan X team' });
    // Maulik §112 #3: the Captain sees it from the game, never a staff identity.
    for (const v of [titled, plain]) {
      expect(Object.keys(v).sort()).toEqual(
        [
          'body',
          'category',
          'created_at',
          'deeplink',
          'expires_at',
          'id',
          'nt',
          'read',
          'retention',
          'title',
          'type',
          'vars',
        ].sort(),
      );
      expect(Object.keys(v.vars).every((k) => k === 'title')).toBe(true);
    }
    await expect(
      service.write({
        userId: USER,
        type: InboxMessageType.ADMIN_NOTICE,
        sourceRef: 'notice-3',
        template: 'titled',
        text,
      }),
    ).rejects.toMatchObject({ response: { code: 'INBOX_INVALID' } });
  });
});

describe('Inbox copy files', () => {
  const placeholders = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

  it('every registered template has EN title/body using only its vars', () => {
    for (const [type, variants] of Object.entries(INBOX_TEMPLATES)) {
      for (const [variant, def] of Object.entries(variants!)) {
        const copy = (
          en as Record<string, Record<string, { title: string; body: string }>>
        )[type]?.[variant];
        expect(copy?.title).toBeTruthy();
        expect(copy?.body).toBeTruthy();
        const allowed = new Set([...def.vars, ...(def.text ? ['text'] : [])]);
        for (const p of [
          ...placeholders(copy.title),
          ...placeholders(copy.body),
        ]) {
          expect(allowed.has(p)).toBe(true);
        }
      }
    }
  });

  it('every EN template is registered', () => {
    for (const [type, variants] of Object.entries(en)) {
      for (const variant of Object.keys(variants)) {
        expect(
          INBOX_TEMPLATES[type as InboxMessageType]?.[variant],
        ).toBeDefined();
      }
    }
  });
});

describe('NT-039 Purchase refunded (BF12; Notifications 2026-11-25)', () => {
  const refund = (variant: string, balance: string) => ({
    userId: USER,
    type: InboxMessageType.REFUND,
    sourceRef: `iap:${variant}`,
    template: variant,
    vars: {
      store: 'Google Play',
      pack_name: { en: 'Pouch', ar: null },
      rg_amount: '550',
      balance_rg: balance,
      order_id: 'GPA.1',
    },
  });

  it('is the NT-039 catalog row: System, kept for the life of the account (R19), "View balance" → store/rg', () => {
    expect(INBOX_TYPES[InboxMessageType.REFUND]).toEqual({
      retention: InboxRetention.LIFE,
      category: 'system',
      nt: 'NT-039',
      deeplink: 'sultanx://store/rg',
    });
    // Copy sheet variables: store, pack_name, rg_amount, balance_rg.
    for (const v of ['rg_pack', 'rg_pack_negative']) {
      expect(
        [...INBOX_TEMPLATES[InboxMessageType.REFUND]![v].vars].sort(),
      ).toEqual(['balance_rg', 'pack_name', 'rg_amount', 'store']);
    }
  });

  it('renders the GDD copy; below 0 adds the "covers this first" line; kept for the life of the account', async () => {
    const { repo, now, service } = setup();
    await service.write(refund('rg_pack', '0'));
    await service.write(refund('rg_pack_negative', '-250'));
    const { data } = await service.list(USER, Language.ENGLISH);
    const byTemplate = (t: string) =>
      data.find((m) => m.vars.balance_rg === (t === 'rg_pack' ? '0' : '-250'))!;
    expect(byTemplate('rg_pack')).toMatchObject({
      nt: 'NT-039',
      category: 'system',
      title: 'Purchase refunded',
      body: 'Google Play refunded your Pouch. 550 RG has been removed from your balance.',
      deeplink: 'sultanx://store/rg',
      retention: InboxRetention.LIFE,
      expires_at: null,
    });
    expect(byTemplate('rg_pack_negative').body).toBe(
      'Google Play refunded your Pouch. 550 RG has been removed from your balance. Your balance is now -250 RG. Your next Royal Gold purchase covers this first.',
    );
    expect(repo.rows[0].expiresAt).toBeNull();
    now.value = new Date(now.value.getTime() + 400 * DAY);
    expect((await service.list(USER, Language.ENGLISH)).data).toHaveLength(2);
  });
});

describe('BF53 · TC-896 lapse notice date', () => {
  it('an ISO end_date stored before BF53 reads as a date (server clock); vars keep the stored value', async () => {
    const { repo, service } = setup();
    await service.write({
      userId: USER,
      type: InboxMessageType.SUBSCRIPTION_LAPSE,
      sourceRef: 'sub-lapse:old',
      vars: {
        sku_name: 'Falcon Vault',
        end_date: '2026-12-10T22:55:42.522Z',
        lapse_effect: 'Vault claims have stopped.',
      },
    });
    const v = service.view(repo.rows[0] as never, Language.ENGLISH);
    // 22:55 UTC = 01:55 on 11 Dec in Asia/Riyadh
    expect(v.body).toBe(
      'Falcon Vault ended on 11 Dec 2026. Everything you own stays yours. Vault claims have stopped.',
    );
    expect(v.vars.end_date).toBe('2026-12-10T22:55:42.522Z');
  });

  it('a date already written for players stays as it is', async () => {
    const { repo, service } = setup();
    await service.write({
      userId: USER,
      type: InboxMessageType.SUBSCRIPTION_LAPSE,
      sourceRef: 'sub-lapse:new',
      vars: {
        sku_name: "Sultan's VIP Circle",
        end_date: '10 Dec 2026',
        lapse_effect: 'VIP frame and title are greyed out.',
      },
    });
    const v = service.view(repo.rows[0] as never, Language.ENGLISH);
    expect(v.body).toContain('ended on 10 Dec 2026.');
  });
});

describe('BF73 · NT-040 / NT-041, the late void (Notifications Copy)', () => {
  it.each([
    [
      InboxMessageType.MATCH_VOIDED,
      'NT-040',
      'Match not counted',
      'A match was not counted due to a validation issue. Its results and match rewards were removed.',
    ],
    [
      InboxMessageType.MATCH_CORRECTED,
      'NT-041',
      'Match result corrected',
      'A past match was reviewed. Your result was corrected to a win and the missing rewards were added.',
    ],
  ])(
    '%s: the GDD text, System, once per match, kept for the life of the account',
    async (type, nt, title, body) => {
      const { now, service } = setup();
      const message = { userId: USER, type, sourceRef: 'match:m1' };
      expect((await service.write(message)).created).toBe(true);
      expect((await service.write(message)).created).toBe(false);
      now.value = new Date(now.value.getTime() + 400 * DAY);
      const { data } = await service.list(USER, Language.ENGLISH);
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        nt,
        title,
        body,
        category: 'system',
        deeplink: 'sultanx://inbox',
        retention: InboxRetention.LIFE,
        expires_at: null,
      });
    },
  );
});

describe('BF61 A2-I3 · NT-031 title (Notifications Copy NT-031)', () => {
  it('is always "Treasury Statement", with no season number (en + ar)', () => {
    expect(en.treasury_statement.default.title).toBe('Treasury Statement');
    expect(ar.treasury_statement.default.title).toBe('كشف الخزينة');
    // The body (the typed statement) may still name the season.
    expect(en.treasury_statement.default.body).toBe('{text}');
  });
});

describe('BF71 · NT-042 "Level reward arrived" (Level Rewards #14)', () => {
  it('GDD copy, one message per item, kept 90 days, opens the Garage', async () => {
    const { repo, now, service } = setup();
    const send = () =>
      service.write({
        userId: USER,
        type: InboxMessageType.LEVEL_REWARD,
        sourceRef: 'level_reward:abc',
        vars: { level: 4, item_name: 'Pearl Frame', item_code: 'NFR-028' },
      });
    expect((await send()).created).toBe(true);
    expect((await send()).created).toBe(false);
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0].expiresAt?.getTime()).toBe(
      now.value.getTime() + 90 * DAY,
    );
    const v = service.view(repo.rows[0] as never, Language.ENGLISH);
    expect(v).toMatchObject({
      title: 'Your Level 4 reward is here',
      body: 'Pearl Frame is now in your Garage.',
      deeplink: 'sultanx://garage',
      vars: { item_code: 'NFR-028' },
    });
  });
});
