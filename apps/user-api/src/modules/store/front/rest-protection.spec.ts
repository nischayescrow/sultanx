import { ConflictException, ForbiddenException } from '@nestjs/common';
import { StoreFrontService } from './store-front.service';
import { protectedAmong, restProtection } from './rest-protection';
import { storeItem } from './store-items';
import { DAY_MS } from './store-calendar';

const NOW = new Date('2027-02-10T09:00:00Z');
const OLD = new Date('2026-12-01T00:00:00Z');

/** A store context with every item old, no deal, no Earned Edition, 14 protected days. */
const ctx = (
  over: {
    released?: Record<string, Date>;
    earned?: string[];
    deals?: string[];
  } = {},
) =>
  ({
    now: NOW,
    cfg: { surfacing: { rest_protect_days: 14, rest_cycles: 2 } },
    rel: {
      releasedAt: (code: string) => over.released?.[code] ?? OLD,
    },
    earned: new Map((over.earned ?? []).map((c) => [c, {}])),
    deals: new Map((over.deals ?? []).map((c) => [c, {}])),
  }) as never;

// Three real store items (the context here has no pools at all).
const [A, B, C] = ['CAR-004', 'CAR-006', 'CAR-007'];

describe('restProtection (BF68 item 12, Surfacing #20)', () => {
  it('the three reasons, in this order, and null for a free item', () => {
    expect(restProtection(ctx(), A)).toBeNull();
    // a release inside rest_protect_days
    const fresh = { [A]: new Date(NOW.getTime() - 3 * DAY_MS) };
    expect(restProtection(ctx({ released: fresh }), A)).toBe('new');
    // exactly the protected number of days ago is no longer new
    const edge = { [A]: new Date(NOW.getTime() - 14 * DAY_MS) };
    expect(restProtection(ctx({ released: edge }), A)).toBeNull();
    expect(restProtection(ctx({ earned: [A] }), A)).toBe('earned_edition');
    expect(restProtection(ctx(), A, { earnedEdition: true })).toBe(
      'earned_edition',
    );
    expect(restProtection(ctx({ deals: [A] }), A)).toBe('live_deal');
    // new wins over the others
    expect(
      restProtection(ctx({ released: fresh, deals: [A], earned: [A] }), A),
    ).toBe('new');
  });

  it('lists each protected code once with its reason', () => {
    const c = ctx({ deals: [B], earned: [C] });
    expect(protectedAmong(c, [A, B, C, B], () => undefined)).toEqual([
      { code: B, reason: 'live_deal' },
      { code: C, reason: 'earned_edition' },
    ]);
  });
});

describe('adminRest refuses protected items (BF68 item 12)', () => {
  const service = (context: unknown) => {
    const rest = jest.fn(async (codes: string[]) => codes.length);
    const svc = Object.create(StoreFrontService.prototype) as StoreFrontService;
    Object.assign(svc, {
      store: { context: async () => context },
      repo: { rest },
    });
    return { svc, rest };
  };

  it('one protected code refuses the whole call, names each item and why, rests nothing', async () => {
    const { svc, rest } = service(ctx({ deals: [B], earned: [C] }));
    const e = await svc.adminRest([A, B, C], 'actor').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConflictException);
    const body = (e as ConflictException).getResponse() as {
      code: string;
      message: string;
      items: { code: string; reason: string }[];
    };
    expect(body.code).toBe('STORE_REST_PROTECTED');
    expect(body.items).toEqual([
      { code: B, reason: 'live_deal' },
      { code: C, reason: 'earned_edition' },
    ]);
    expect(body.message).toContain(`${B} is in a live deal`);
    expect(body.message).toContain(`${C} is an Earned Edition`);
    expect(rest).not.toHaveBeenCalled();
  });

  it('a new release is refused too, and an item outside the Car / Souk pools is still checked', async () => {
    const fresh = { [A]: new Date(NOW.getTime() - DAY_MS) };
    const { svc, rest } = service(ctx({ released: fresh }));
    await expect(svc.adminRest([A], 'actor')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(rest).not.toHaveBeenCalled();
  });

  it('unprotected store items are rested; a code that is not a store item is still refused first', async () => {
    const { svc, rest } = service(ctx());
    await expect(svc.adminRest([A, B], 'actor')).resolves.toEqual({
      data: { rested: 2 },
    });
    expect(rest).toHaveBeenCalledTimes(1);
    expect(storeItem('NOPE-1')).toBeUndefined();
    await expect(svc.adminRest(['NOPE-1'], 'actor')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
