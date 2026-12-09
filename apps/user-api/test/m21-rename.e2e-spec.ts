/**
 * M21 Rename Card (STO-27, RNC-001) against the development Mongo and Redis:
 * - GET /rename-cards: the 1 / 3 / 5 packs at 250 / 600 / 900 RG and the
 *   cards held (the R17 free card counts);
 * - buy a pack with RG through the M17 pipeline: RG debited once, cards
 *   added, a retry with the same key charges nothing; not enough RG → refused;
 * - rename uses a card, the old name goes to My names and stays reserved;
 *   a taken name (any case) is refused;
 * - ADM-18b Remove Username on an Offensive Username/Profile case: a
 *   generated name, no free card (Customer Support #9), case Name removed,
 *   NT-037 with the new name; the removed name never
 *   returns to My names and nobody (owner included) can take it; other
 *   reasons are refused;
 * - ADM-21b Grant Rename Card from a ticket: one card per click key;
 * - My names (Auth #22–24): free switch once every 7 days; a 6th name drops
 *   the oldest saved one, which stays reserved for its owner only;
 * - Recently renamed (Profile #19, Friend #36): `renamed.previous` on the
 *   profile card and the friend card for 7 days, never a removed name.
 * - The RNC-001 stack (Maulik §40): `player-inventory.renameCards` is the one
 *   count; the starter card, packs (+3, RG −600; a retry adds nothing), a
 *   rename (−1), ADM-21b and Level 12 each write one audit row (ADM-18
 *   adds no card),
 *   so Σ audit rows = stack, and profile, INV-07 and STO-27 show the same
 *   count; two renames on one card → one wins.
 * Guests are `pc2_m21-*`; their orders, ledger rows, credits, name history,
 * tickets and report cases are removed afterwards (inventories and reward
 * grants by the harness).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m21-rename --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { WalletService } from '../src/modules/wallet/wallet.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthType } from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { LevelRewardService } from '../src/modules/reward-grant/level-reward.service';
import {
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { signUp } from './utils/sign-up';

const DEVICE = { device: 'Pixel 8', os: 'Android 15', app_version: '1.0.0' };

describe('M21 Rename Card (e2e)', () => {
  let h: E2eHarness;
  let wallet: WalletService;
  let buyer: GuestSession;
  let reporter: GuestSession;
  let target: GuestSession;
  let other: GuestSession;
  let support: GuestSession;
  let namer: GuestSession;
  let racer: GuestSession;
  const prevTx = process.env.MONGO_TRANSACTIONS;

  const call = (
    s: GuestSession,
    method: 'get' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const idem = (tag: string) =>
    `m21-e2e-${tag}-${Date.now()}-${Math.random()}`.slice(0, 80);
  const name = (tag: string) => `M21${tag}${Date.now().toString(36).slice(-6)}`;
  const balances = async (s: GuestSession) => {
    const res = await call(s, 'get', '/wallet/balances');
    return {
      rc: res.body.data.totalRc as number,
      rg: res.body.data.totalRg as number,
    };
  };
  const cards = async (s: GuestSession) =>
    (await call(s, 'get', '/rename-cards')).body.data.rename_cards as number;
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  /** The RNC-001 stack on the inventory (undefined = never written). */
  const stackOf = async (s: GuestSession) =>
    (
      await h.connection
        .collection('player-inventory')
        .findOne({ userId: oid(s) }, { projection: { renameCards: 1 } })
    )?.renameCards as number | undefined;
  /** Σ of the audit rows. */
  const auditOf = async (s: GuestSession) => {
    const [row] = await h.connection
      .collection('rename_card_credits')
      .aggregate<{ n: number }>([
        { $match: { userId: oid(s) } },
        { $group: { _id: null, n: { $sum: '$qty' } } },
      ])
      .toArray();
    return row?.n ?? 0;
  };
  /** Profile (self), INV-07 My names, STO-27: the same count, = stack = Σ audit. */
  const expectCards = async (s: GuestSession, n: number) => {
    const [profile, names, shop] = await Promise.all([
      call(s, 'get', `/profile/${s.playerId}`),
      call(s, 'get', '/profile/names'),
      call(s, 'get', '/rename-cards'),
    ]);
    expect([
      profile.body.data.rename_cards,
      names.body.data.rename_cards,
      shop.body.data.rename_cards,
    ]).toEqual([n, n, n]);
    expect(await stackOf(s)).toBe(n);
    expect(await auditOf(s)).toBe(n);
  };
  const credit = (s: GuestSession, amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency.RG,
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'm21_e2e',
      idempotencyKey: `m21-e2e:${s.mongoId}:RG:${amount}:${Math.random()}`,
    });

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    wallet = h.app.get(WalletService);
    buyer = await h.auth('pc2_m21-buyer');
    await signUp(h.connection, buyer); // TC-827: RG buys need a sign-up
    reporter = await h.auth('pc2_m21-reporter');
    target = await h.auth('pc2_m21-target');
    other = await h.auth('pc2_m21-other');
    support = await h.auth('pc2_m21-support');
    namer = await h.auth('pc2_m21-namer');
    await signUp(h.connection, namer); // TC-827: RG buys need a sign-up
    racer = await h.auth('pc2_m21-racer');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(support.mongoId) },
        { $set: { role: 7 } },
      );
  }, 180000);

  afterAll(async () => {
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    const ids = h.cleanup.getUserIds().map((id) => new Types.ObjectId(id));
    const db = h.connection;
    try {
      const tickets = await db
        .collection('support_tickets')
        .find({ userId: { $in: ids } }, { projection: { _id: 1 } })
        .toArray();
      await Promise.all([
        db
          .collection('support_attachments')
          .deleteMany({ ticketId: { $in: tickets.map((t) => t._id) } }),
        ...[
          'support_tickets',
          'store_orders',
          'wallet_transactions',
          'rename_card_credits',
          'user_name_history',
          'inbox_messages',
        ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
        db
          .collection('player_reports')
          .deleteMany({ reporterId: { $in: ids } }),
        db.collection('report_cases').deleteMany({ reportedId: { $in: ids } }),
      ]);
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  describe('STO-27 Rename Cards shop', () => {
    it('lists the GDD packs and the free card (R17)', async () => {
      const res = await call(buyer, 'get', '/rename-cards');
      expect(res.status).toBe(200);
      expect(
        res.body.data.packs.map((p: { cards: number; price_rg: number }) => [
          p.cards,
          p.price_rg,
        ]),
      ).toEqual([
        [1, 250],
        [3, 600],
        [5, 900],
      ]);
      expect(res.body.data.rename_cards).toBe(1);
    });

    it('the starter card is a stack of 1 with one audit row (source starter, +1)', async () => {
      await expectCards(buyer, 1);
      const rows = await h.connection
        .collection('rename_card_credits')
        .find({ userId: oid(buyer) })
        .toArray();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        qty: 1,
        source: 'starter',
        ref: `starter:${buyer.mongoId}`,
      });
    });

    it('not enough RG: refused, nothing credited', async () => {
      // A new guest's starting RG (if any) must be under one card.
      if ((await balances(buyer)).rg >= 250) return;
      const res = await call(buyer, 'post', '/rename-cards/purchase', {
        cards: 1,
        idempotencyKey: idem('poor'),
      });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(await cards(buyer)).toBe(1);
    });

    it('an unknown pack size is a 400', async () => {
      const res = await call(buyer, 'post', '/rename-cards/purchase', {
        cards: 2,
        idempotencyKey: idem('two'),
      });
      expect(res.status).toBe(400);
    });

    it('buys 3 cards for 600 RG once; a retry with the same key is free', async () => {
      await credit(buyer, 1000);
      const before = await balances(buyer);
      const key = idem('buy3');
      const res = await call(buyer, 'post', '/rename-cards/purchase', {
        cards: 3,
        idempotencyKey: key,
      });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        replay: false,
        cards: 3,
        price_rg: 600,
        rename_cards: 4,
        balances: { rc: before.rc, rg: before.rg - 600 },
      });

      const again = await call(buyer, 'post', '/rename-cards/purchase', {
        cards: 3,
        idempotencyKey: key,
      });
      expect(again.body.data).toMatchObject({ replay: true, rename_cards: 4 });
      expect(await balances(buyer)).toEqual({
        rc: before.rc,
        rg: before.rg - 600,
      });
      const order = await h.connection
        .collection('store_orders')
        .findOne({ userId: new Types.ObjectId(buyer.mongoId), key });
      expect(order).toMatchObject({ sku: 'rename:3', currency: 'RG' });
      // One audit row for the pack (+3), none for the retry; stack 4 = Σ rows.
      const packRows = await h.connection
        .collection('rename_card_credits')
        .find({ userId: oid(buyer), source: 'store' })
        .toArray();
      expect(packRows).toHaveLength(1);
      expect(packRows[0]).toMatchObject({
        qty: 3,
        ref: `store:${buyer.mongoId}:${key}`,
      });
      await expectCards(buyer, 4);
    });

    it('a rename uses one card; the old name is kept in My names', async () => {
      const old = (await call(buyer, 'get', '/profile/names')).body.data
        .active as string;
      const fresh = name('b');
      const ren = await call(buyer, 'post', '/profile/rename', {
        username: fresh,
      });
      expect(ren.status).toBe(200);
      const names = await call(buyer, 'get', '/profile/names');
      expect(names.body.data.active).toBe(fresh);
      expect(names.body.data.saved).toContain(old);
      expect(names.body.data.rename_cards).toBe(3);
      const used = await h.connection
        .collection('rename_card_credits')
        .find({ userId: oid(buyer), source: 'rename' })
        .toArray();
      expect(used).toHaveLength(1);
      expect(used[0].qty).toBe(-1);
      await expectCards(buyer, 3);
    });

    it('two renames at once on the last card: one wins, the other is NO_RENAME_CARD', async () => {
      await expectCards(racer, 1);
      const [a, b] = await Promise.all([
        call(racer, 'post', '/profile/rename', { username: name('r1') }),
        call(racer, 'post', '/profile/rename', { username: name('r2') }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(JSON.stringify(a.status === 409 ? a.body : b.body)).toContain(
        'NO_RENAME_CARD',
      );
      await expectCards(racer, 0);
    });

    it('a name already taken (any case) is refused and no card is used', async () => {
      const taken = (await call(buyer, 'get', '/profile/names')).body.data
        .active as string;
      const res = await call(other, 'post', '/profile/rename', {
        username: taken.toLowerCase(),
      });
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).toContain('USERNAME_TAKEN');
      await expectCards(other, 1);
    });
  });

  describe('Names ignore case (Garage #10, Auth #21; BF13)', () => {
    const base = `Zain${Date.now().toString(36).slice(-6)}`;
    let racerName: string;
    beforeAll(async () => {
      const u = await h.connection
        .collection('users')
        .findOne({ _id: oid(racer) }, { projection: { firstName: 1 } });
      racerName = u!.firstName as string;
      await h.connection
        .collection('users')
        .updateOne({ _id: oid(racer) }, { $set: { firstName: base } });
    });
    afterAll(async () => {
      await h.connection
        .collection('users')
        .updateOne({ _id: oid(racer) }, { $set: { firstName: racerName } });
    });

    it('sign-up: a provider name that differs only in case gets # + 4 digits, not an error', async () => {
      const auth = h.app.get(AuthService);
      const lower = base.toLowerCase();
      const got = await auth.generateUniqueUserName(AuthType.GOOGLE, lower);
      expect(got).toMatch(new RegExp(`^${lower}#[0-9]{4}$`));
      // an unused provider name is kept as it is
      const free = `${lower}x`;
      expect(await auth.generateUniqueUserName(AuthType.GOOGLE, free)).toBe(
        free,
      );
    });

    it('the unique index refuses a second Captain with the same name in another case', async () => {
      await expect(
        h.connection
          .collection('users')
          .updateOne(
            { _id: oid(other) },
            { $set: { firstName: base.toUpperCase() } },
          ),
      ).rejects.toMatchObject({ code: 11000 });
    });
  });

  describe('My names (Auth #22–24) and Recently renamed (Profile #19, Friend #36)', () => {
    it('free switch back to a saved name, then the 7-day cooldown', async () => {
      const names = await call(buyer, 'get', '/profile/names');
      const back = names.body.data.saved[0] as string;
      const sw = await call(buyer, 'post', '/profile/names/switch', {
        username: back,
      });
      expect(sw.status).toBe(200);
      expect(sw.body.data.my_names.active).toBe(back);
      expect(sw.body.data.my_names.canSwitch).toBe(false);
      // No card used by a switch.
      expect(sw.body.data.my_names.rename_cards).toBe(
        names.body.data.rename_cards,
      );
      const again = await call(buyer, 'post', '/profile/names/switch', {
        username: names.body.data.active as string,
      });
      expect(again.status).toBe(409);
      expect(JSON.stringify(again.body)).toContain('NAME_SWITCH_COOLDOWN');
      // Buying a new name is not limited by the cooldown.
      const fresh = await call(buyer, 'post', '/profile/rename', {
        username: name('c'),
      });
      expect(fresh.status).toBe(200);
    });

    it('a 6th name drops the oldest saved one; it stays reserved for its owner', async () => {
      await credit(namer, 1500);
      for (const [cards, tag] of [
        [5, 'n5'],
        [3, 'n3'],
      ] as const) {
        const buy = await call(namer, 'post', '/rename-cards/purchase', {
          cards,
          idempotencyKey: idem(tag),
        });
        expect(buy.status).toBe(200);
      }
      expect(await cards(namer)).toBe(9);

      const stamp = Date.now().toString(36).slice(-5);
      const made = [1, 2, 3, 4, 5, 6].map((i) => `M21q${i}${stamp}`);
      for (const n of made) {
        const r = await call(namer, 'post', '/profile/rename', {
          username: n,
        });
        expect(r.status).toBe(200);
      }
      const names = await call(namer, 'get', '/profile/names');
      expect(names.body.data.active).toBe(made[5]);
      expect(names.body.data.saved).toEqual([
        made[4],
        made[3],
        made[2],
        made[1],
      ]);
      expect(names.body.data.rename_cards).toBe(3);

      // The dropped name: nobody else can take it, no free switch back,
      // but its owner can buy it back with a card.
      const steal = await call(other, 'post', '/profile/rename', {
        username: made[0],
      });
      expect(steal.status).toBe(409);
      const sw = await call(namer, 'post', '/profile/names/switch', {
        username: made[0],
      });
      expect(sw.status).toBeGreaterThanOrEqual(400);
      const buyBack = await call(namer, 'post', '/profile/rename', {
        username: made[0],
      });
      expect(buyBack.status).toBe(200);
      expect(await cards(namer)).toBe(2);
    });

    it('the ↺: previous name on the profile card and the friend card', async () => {
      const before = (await call(namer, 'get', '/profile/names')).body.data
        .saved[0] as string;
      const profile = await call(other, 'get', `/profile/${namer.playerId}`);
      expect(profile.status).toBe(200);
      expect(profile.body.data.renamed).toMatchObject({ previous: before });

      const search = await call(
        other,
        'get',
        `/friends/search?q=${namer.playerId}`,
      );
      expect(search.status).toBe(200);
      expect(search.body.data.player.renamed).toMatchObject({
        previous: before,
      });

      // Never renamed → no ↺.
      const plain = await call(namer, 'get', `/profile/${reporter.playerId}`);
      expect(plain.body.data.renamed).toBeNull();
    });
  });

  describe('ADM-18b Remove Username', () => {
    it('refused on a case that is not Offensive Username/Profile', async () => {
      const report = await call(reporter, 'post', '/reports', {
        player_id: target.playerId,
        reason: 'harassment',
        surface: 'profile',
      });
      expect(report.status).toBe(200);
      const res = await call(
        support,
        'post',
        `/support/admin/report-cases/${report.body.data.case_id}/remove-username`,
        {},
      );
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('REASON_NOT_OFFENSIVE');
    });

    it('generated name, no free card; the removed name is blocked for everyone', async () => {
      const bad = name('x');
      expect(
        (await call(target, 'post', '/profile/rename', { username: bad }))
          .status,
      ).toBe(200);
      expect(await cards(target)).toBe(0);

      const report = await call(reporter, 'post', '/reports', {
        player_id: target.playerId,
        reason: 'offensive_profile',
        surface: 'profile',
      });
      expect(report.status).toBe(200);
      const caseId = report.body.data.case_id as string;

      const res = await call(
        support,
        'post',
        `/support/admin/report-cases/${caseId}/remove-username`,
        { note: 'm21 e2e' },
      );
      expect(res.status).toBe(200);
      expect(res.body.data.username).toMatch(/^Guest#\d{7}$/);
      expect(res.body.data.rename_cards).toBe(0);

      const kase = await h.connection
        .collection('report_cases')
        .findOne({ _id: new Types.ObjectId(caseId) });
      expect(kase?.status).toBe('name_removed');
      // NT-037 (Notifications Copy): the Captain's Inbox row, the new name and
      // the reason by name.
      const inbox = await call(target, 'get', '/v1/notif/inbox');
      expect(JSON.stringify(inbox.body)).toContain('username_moderated');
      expect(JSON.stringify(inbox.body)).toContain(
        `Moderation changed your Username to ${res.body.data.username as string} (reason: Offensive Username or profile).`,
      );

      const names = await call(target, 'get', '/profile/names');
      expect(names.body.data.active).toBe(res.body.data.username);
      expect(names.body.data.saved).not.toContain(bad);
      // ADM-18: no card and no audit row (Customer Support #9).
      await expectCards(target, 0);
      expect(
        await h.connection.collection('rename_card_credits').findOne({
          userId: oid(target),
          ref: `moderation:${caseId}`,
        }),
      ).toBeNull();
      // The removed name is never shown as "Previously".
      const card = await call(other, 'get', `/profile/${target.playerId}`);
      expect(card.body.data.renamed).toBeNull();

      // Owner can't switch or rename back; nobody else can take it.
      const back = await call(target, 'post', '/profile/names/switch', {
        username: bad,
      });
      expect(back.status).toBeGreaterThanOrEqual(400);
      const reuse = await call(target, 'post', '/profile/rename', {
        username: bad,
      });
      expect(reuse.status).toBe(409);
      expect(JSON.stringify(reuse.body)).toContain('USERNAME_TAKEN');
      const steal = await call(other, 'post', '/profile/rename', {
        username: bad,
      });
      expect(steal.status).toBe(409);

      // Second click on the same case.
      const twice = await call(
        support,
        'post',
        `/support/admin/report-cases/${caseId}/remove-username`,
        {},
      );
      expect(twice.status).toBe(400);
      expect(JSON.stringify(twice.body)).toContain('CASE_NOT_OPEN');
    });

    it('a player cannot call it', async () => {
      const res = await call(
        reporter,
        'post',
        `/support/admin/report-cases/${new Types.ObjectId()}/remove-username`,
        {},
      );
      expect(res.status).toBe(403);
    });
  });

  describe('ADM-21b Grant Rename Card', () => {
    it('one card per click key to the ticket Captain', async () => {
      const t = await call(other, 'post', '/support/tickets', {
        category: 'account',
        description: 'Please rename me\nMy name has a typo',
        device: DEVICE,
      });
      expect(t.status).toBe(200);
      const ticketNo = t.body.data.ticket_no as string;
      const before = await cards(other);

      const count = await call(
        support,
        'get',
        `/support/admin/tickets/${ticketNo}/rename-cards`,
      );
      expect(count.status).toBe(200);
      expect(JSON.stringify(count.body)).toContain(String(before));

      const key = idem('grant');
      const g = await call(
        support,
        'post',
        `/support/admin/tickets/${ticketNo}/rename-card`,
        { idempotencyKey: key },
      );
      expect(g.status).toBe(200);
      expect(g.body.data).toMatchObject({
        granted: true,
        rename_cards: before + 1,
      });
      const retry = await call(
        support,
        'post',
        `/support/admin/tickets/${ticketNo}/rename-card`,
        { idempotencyKey: key },
      );
      expect(retry.body.data).toMatchObject({
        granted: false,
        rename_cards: before + 1,
      });
      expect(await cards(other)).toBe(before + 1);
      await expectCards(other, before + 1);
    });
  });

  describe('Level 12 Rename Card and Σ audit = stack (Maulik §40)', () => {
    it('L12 adds one card with its grant-key audit row; a retry adds nothing', async () => {
      const levels = h.app.get(LevelRewardService);
      const before = await cards(reporter);
      const grant = await levels.grantLevel(reporter.mongoId, 12);
      expect(grant.item).toMatchObject({
        itemCode: 'RNC-001',
        status: 'granted',
      });
      await levels.grantLevel(reporter.mongoId, 12);
      expect(
        await h.connection
          .collection('rename_card_credits')
          .countDocuments({ userId: oid(reporter), source: 'reward' }),
      ).toBe(1);
      await expectCards(reporter, before + 1);
    });

    it('every guest: Σ audit rows = stack', async () => {
      for (const s of [buyer, reporter, target, other, support, namer, racer]) {
        const stack = await stackOf(s);
        expect(typeof stack).toBe('number');
        expect(await auditOf(s)).toBe(stack);
      }
    });
  });
});
