import { Types } from 'mongoose';
import { TicketPurchaseService } from './ticket-purchase.service';

/** BF34a #13 · ADM-21b Purchase panel. */
const USER = '507f1f77bcf86cd799439011';
const AT = new Date('2026-11-20T08:00:00Z');
const REFUND = new Date('2026-11-25T08:00:00Z');
const PLAY_URL = 'https://support.google.com/googleplay';

function query<T>(result: T) {
  const q = { lean: jest.fn(() => q), exec: jest.fn(async () => result) };
  return q;
}

describe('TicketPurchaseService', () => {
  const tickets = { findByNo: jest.fn() };
  const config = { get: jest.fn() };
  const purchases = { findOne: jest.fn() };
  const subscriptions = { findOne: jest.fn() };
  let svc: TicketPurchaseService;

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockResolvedValue({
      store_support_urls: { google_play: PLAY_URL, app_store: null },
    });
    purchases.findOne.mockReturnValue(query(null));
    subscriptions.findOne.mockReturnValue(query(null));
    svc = new TicketPurchaseService(
      tickets as never,
      config as never,
      purchases as never,
      subscriptions as never,
    );
  });

  it('a ticket with no order id: lookup none, link still shown', async () => {
    tickets.findByNo.mockResolvedValue({ userId: USER, context: {} });
    await expect(svc.ofTicket('T-1')).resolves.toMatchObject({
      order_id: null,
      lookup: 'none',
      store_support_url: PLAY_URL,
    });
    expect(purchases.findOne).not.toHaveBeenCalled();
  });

  it('an unknown ticket is null', async () => {
    tickets.findByNo.mockResolvedValue(null);
    await expect(svc.ofTicket('T-404')).resolves.toBeNull();
  });

  it("finds an RG pack among this Captain's own orders only", async () => {
    purchases.findOne.mockReturnValue(
      query({
        status: 'refunded',
        productId: 'rg_pack_500',
        rg: 500,
        vipBonusRg: 50,
        grantedAt: AT,
        refundedAt: REFUND,
      }),
    );
    const view = await svc.lookup(USER, ' GPA.1234 ');
    const [filter] = purchases.findOne.mock.calls[0];
    expect(String(filter.userId)).toBe(USER);
    expect(filter.orderId).toBe('GPA.1234');
    expect(view).toEqual({
      order_id: ' GPA.1234 ',
      lookup: 'found',
      kind: 'rg_pack',
      state: 'refunded',
      product_id: 'rg_pack_500',
      rg: 550,
      purchased_at: AT.toISOString(),
      refunded_at: REFUND.toISOString(),
      store_support_url: PLAY_URL,
    });
  });

  it('a subscription term: refunded when that term was revoked', async () => {
    subscriptions.findOne.mockReturnValue(
      query({
        state: 'active',
        productId: 'vip_monthly',
        startedAt: AT,
        terms: [{ orderId: 'GPA.9..0', startAt: AT, revokedAt: REFUND }],
      }),
    );
    const view = await svc.lookup(USER, 'GPA.9..0');
    expect(view).toMatchObject({
      lookup: 'found',
      kind: 'subscription',
      state: 'refunded',
      product_id: 'vip_monthly',
      rg: null,
      refunded_at: REFUND.toISOString(),
    });
  });

  it('not found when no own order matches; null link when config fails', async () => {
    config.get.mockRejectedValue(new Error('missing'));
    const view = await svc.lookup(new Types.ObjectId().toHexString(), 'X');
    expect(view.lookup).toBe('not_found');
    expect(view.store_support_url).toBeNull();
  });
});
