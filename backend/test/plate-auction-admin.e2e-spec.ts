/**
 * Admin auction close / cancel (ADM-14, MF1): escrowed RG goes back through
 * the game ledger (source refund, one key per bid), never an admin write.
 * Admin and Live Ops only. Uses throwaway auctions on unused plate ids, a
 * disposable bidder and deletes every row it adds.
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

describe('Plate auction admin close / cancel (e2e)', () => {
  let h: E2eHarness;
  let liveOps: GuestSession;
  let support: GuestSession;
  let bidder: GuestSession;
  const auctionIds: Types.ObjectId[] = [];

  const setRole = (s: GuestSession, role: number) =>
    h.connection
      .collection('users')
      .updateOne({ _id: new Types.ObjectId(s.mongoId) }, { $set: { role } });

  /** A live auction with one escrowed ACTIVE bid of `amount` (below reserve). */
  async function liveAuctionWithBid(amount: number) {
    const now = Date.now();
    const auctionId = new Types.ObjectId();
    const bidId = new Types.ObjectId();
    auctionIds.push(auctionId);
    await h.connection.collection('plate_auctions').insertOne({
      _id: auctionId,
      plateAssetId: 990_000 + Math.floor(Math.random() * 9_000),
      seasonId: 1,
      status: 'live',
      startsAt: new Date(now - 3_600_000),
      endsAt: new Date(now + 3_600_000),
      currency: 'RG',
      reservePrice: 100_000,
      minBid: 10,
      bidIncrement: 10,
      currentHighestBid: amount,
      currentHighestBidderId: new Types.ObjectId(bidder.mongoId),
      currentLeadingBidId: bidId,
      bidCount: 1,
      reserveMet: false,
      closeAttempts: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await h.connection.collection('plate_bids').insertOne({
      _id: bidId,
      auctionId,
      userId: new Types.ObjectId(bidder.mongoId),
      amount,
      status: 'active',
      createdAt: new Date(),
    });
    return { auctionId: auctionId.toHexString(), bidId: bidId.toHexString() };
  }

  const refunds = (bidId: string) =>
    h.connection
      .collection('wallet_transactions')
      .find({ idempotencyKey: `plate-auction:refund:${bidId}` })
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
      await h.connection
        .collection('plate_bids')
        .deleteMany({ auctionId: { $in: auctionIds } });
      await h.connection
        .collection('plate_auctions')
        .deleteMany({ _id: { $in: auctionIds } });
      await h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: new Types.ObjectId(bidder.mongoId) });
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  it('cancel: Support refused; Live Ops cancels and the bid is refunded via the ledger', async () => {
    const { auctionId, bidId } = await liveAuctionWithBid(250);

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

    const rows = await refunds(bidId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 'refund',
      amount: 250,
      direction: 'CREDIT',
    });
    const bid = await h.connection
      .collection('plate_bids')
      .findOne({ _id: new Types.ObjectId(bidId) });
    expect(bid?.status).toBe('refunded');

    const again = await request(h.server)
      .post(`/plate-auction/admin/${auctionId}/cancel`)
      .set(h.authHeader(liveOps.accessToken));
    expect(again.status).toBe(400);
    expect(await refunds(bidId)).toHaveLength(1);
  });

  it('close early: reserve not met → leader refunded, auction closed, no lease', async () => {
    const { auctionId, bidId } = await liveAuctionWithBid(300);

    const res = await request(h.server)
      .post(`/plate-auction/admin/${auctionId}/close`)
      .set(h.authHeader(liveOps.accessToken));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'closed',
      reserveMet: false,
      closeReason: 'reserve_not_met',
    });
    expect(await refunds(bidId)).toHaveLength(1);
  });
});
