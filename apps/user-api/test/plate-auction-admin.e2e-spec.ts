/**
 * Admin auction close / cancel (ADM-14, MF1, M20 escrow model): escrowed RG
 * goes back through the game ledger (source refund, one key per escrow),
 * never an admin write. Admin and Live Ops only. Uses throwaway auctions on
 * random Crown plate IDs, a disposable bidder and deletes every row it adds.
 *
 * Needs the M20 migration on the DB (old `plateAssetId_1_seasonId_1` index).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=plate-auction-admin
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

const CODES = 'BCDEFGHJKLMNPRSTUVWXYZ';

describe('Plate auction admin close / cancel (e2e)', () => {
  let h: E2eHarness;
  let liveOps: GuestSession;
  let support: GuestSession;
  let bidder: GuestSession;
  const auctionIds: Types.ObjectId[] = [];
  const plateKeys: string[] = [];

  const setRole = (s: GuestSession, role: number) =>
    h.connection
      .collection('users')
      .updateOne({ _id: new Types.ObjectId(s.mongoId) }, { $set: { role } });

  /** A live Crown auction where the bidder leads with `max` RG in escrow. */
  async function liveAuctionWithEscrow(max: number) {
    const now = Date.now();
    const auctionId = new Types.ObjectId();
    const escrowId = new Types.ObjectId();
    const code = CODES[Math.floor(Math.random() * CODES.length)];
    const number = String(1 + Math.floor(Math.random() * 9));
    const plateKey = `OMN:${code}:${number}`;
    auctionIds.push(auctionId);
    plateKeys.push(plateKey);
    const userId = new Types.ObjectId(bidder.mongoId);
    await h.connection.collection('plate_auctions').insertOne({
      _id: auctionId,
      plateKey,
      country: 'OMN',
      code,
      number,
      display: `${code} ${number}`,
      kind: 'crown',
      batchId: 'e2e-admin',
      status: 'live',
      startsAt: new Date(now - 3_600_000),
      endsAt: new Date(now + 3_600_000),
      vipUntil: new Date(now - 1000),
      currency: 'RG',
      minBid: 100,
      bidIncrement: 10,
      antiSnipeExtensionMs: 120_000,
      currentHighestBid: 100,
      currentHighestBidderId: userId,
      bidCount: 1,
      reserveMet: false,
      closeAttempts: 0,
      reminders: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await h.connection.collection('plate_escrows').insertOne({
      _id: escrowId,
      auctionId,
      userId,
      max,
      escrowed: max,
      setAt: new Date(now - 60_000),
      status: 'active',
      paid: null,
      refunded: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await h.connection.collection('plate_bids').insertOne({
      auctionId,
      userId,
      amount: max,
      delta: max,
      priceAfter: 100,
      leading: true,
      status: 'active',
      createdAt: new Date(),
    });
    return {
      auctionId: auctionId.toHexString(),
      escrowId: escrowId.toHexString(),
      plateKey,
    };
  }

  const refunds = (escrowId: string) =>
    h.connection
      .collection('wallet_transactions')
      .find({ idempotencyKey: `plate-auction:refund:escrow:${escrowId}` })
      .toArray();

  beforeAll(async () => {
    h = await createE2eHarness();
    liveOps = await h.auth('pa-admin-liveops');
    support = await h.auth('pa-admin-support');
    bidder = await h.auth('pa-admin-bidder');
    await setRole(liveOps, 2);
    await setRole(support, 7);
  }, 180000);

  afterAll(async () => {
    try {
      const db = h.connection;
      await Promise.all([
        db
          .collection('plate_bids')
          .deleteMany({ auctionId: { $in: auctionIds } }),
        db
          .collection('plate_escrows')
          .deleteMany({ auctionId: { $in: auctionIds } }),
        db
          .collection('plate_auctions')
          .deleteMany({ _id: { $in: auctionIds } }),
        db.collection('plates').deleteMany({ key: { $in: plateKeys } }),
        db
          .collection('wallet_transactions')
          .deleteMany({ userId: new Types.ObjectId(bidder.mongoId) }),
      ]);
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  it('cancel: Support refused; Live Ops cancels and the escrow is refunded via the ledger', async () => {
    const { auctionId, escrowId } = await liveAuctionWithEscrow(250);

    const refused = await request(h.server)
      .post(`/plate-auction/admin/${auctionId}/cancel`)
      .set(h.authHeader(support.accessToken));
    expect(refused.status).toBe(403);

    const res = await request(h.server)
      .post(`/plate-auction/admin/${auctionId}/cancel`)
      .set(h.authHeader(liveOps.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'cancelled',
      closeReason: 'cancelled',
    });

    const rows = await refunds(escrowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 'refund',
      amount: 250,
      direction: 'CREDIT',
    });
    const escrow = await h.connection
      .collection('plate_escrows')
      .findOne({ _id: new Types.ObjectId(escrowId) });
    expect(escrow).toMatchObject({ status: 'refunded', refunded: 250 });

    const again = await request(h.server)
      .post(`/plate-auction/admin/${auctionId}/cancel`)
      .set(h.authHeader(liveOps.accessToken));
    expect(again.status).toBe(400);
    expect(await refunds(escrowId)).toHaveLength(1);
  });

  it('close early: the leader owns the plate at the opening bid; the change comes back', async () => {
    const { auctionId, escrowId, plateKey } = await liveAuctionWithEscrow(300);

    const res = await request(h.server)
      .post(`/plate-auction/admin/${auctionId}/close`)
      .set(h.authHeader(liveOps.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'closed',
      reserveMet: true,
      finalPrice: 100,
      closeReason: 'reserve_met',
    });
    const rows = await refunds(escrowId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: 200, direction: 'CREDIT' });
    const plate = await h.connection
      .collection('plates')
      .findOne({ key: plateKey });
    expect(String(plate?.ownerId)).toBe(bidder.mongoId);
  });
});
