/**
 * BF53 · QA TC-476: a Royal Gold-only item can't be wishlisted (Tycoon Economy
 * #9 "Wishlist any RC item", UI Screen List ECO-05d). PUT /store/wishlist/:code
 * refuses it with 400 WISHLIST_RC_ONLY; RC items still add; removing always
 * works (a row wished before the fix stays removable from ECO-04a).
 */
import { BadRequestException } from '@nestjs/common';
import { StoreFrontService } from './store-front.service';
import { storeItem } from './store-items';
import { canWish } from './wishlist-eta';

describe('BF53 · TC-476 Wishlist tracks Royal Coins items only', () => {
  const repo = {
    addWish: jest.fn(() => Promise.resolve(true)),
    removeWish: jest.fn(() => Promise.resolve(true)),
    incStat: jest.fn(() => Promise.resolve()),
  };
  const wallet = {
    getBalances: jest.fn(() => Promise.resolve({ data: { totalRc: 1_300 } })),
  };
  const income = {
    rate: jest.fn(() => Promise.resolve({ per_day: 320, basis: 'regular' })),
  };
  const analytics = { emit: jest.fn() };
  const service = new StoreFrontService(
    {} as never,
    repo as never,
    {} as never,
    wallet as never,
    {} as never,
    {} as never,
    analytics as never,
    {} as never,
    income as never,
    {} as never,
  );
  const now = new Date('2026-12-12T12:00:00.000Z');

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(service as never as { playerContext: () => unknown }, 'playerContext')
      .mockResolvedValue({ now } as never);
  });

  it('canWish: an RC price is needed; Royal Gold only is not', () => {
    expect(canWish(2_500)).toBe(true);
    expect(canWish(0)).toBe(true);
    expect(canWish(null)).toBe(false);
    expect(canWish(undefined)).toBe(false);
  });

  it('DEC-006 Geometric Islamic (900 RG only) is refused, nothing is stored', async () => {
    const item = storeItem('DEC-006');
    expect(item).toBeDefined();
    expect(item!.priceRc).toBeNull();
    expect(item!.priceRg).toBe(900);
    const call = service.setWish('u1', 'DEC-006', true);
    await expect(call).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setWish('u1', 'DEC-006', true)).rejects.toMatchObject({
      response: { code: 'WISHLIST_RC_ONLY' },
    });
    expect(repo.addWish).not.toHaveBeenCalled();
    expect(repo.incStat).not.toHaveBeenCalled();
    expect(analytics.emit).not.toHaveBeenCalled();
  });

  it('an item priced in Royal Coins still adds', async () => {
    const rc = ['RIM-003', 'TRL-001'].map(storeItem).find((i) => i?.priceRc);
    expect(rc).toBeDefined();
    const res = await service.setWish('u1', rc!.code, true);
    expect(res).toEqual({
      data: { itemCode: rc!.code, wishlisted: true, changed: true },
    });
    expect(repo.addWish).toHaveBeenCalledWith('u1', rc!.code, now);
  });

  it('removing a Royal Gold-only row wished before the fix still works', async () => {
    const res = await service.setWish('u1', 'DEC-006', false);
    expect(res).toEqual({
      data: { itemCode: 'DEC-006', wishlisted: false, changed: true },
    });
    expect(repo.removeWish).toHaveBeenCalledWith('u1', 'DEC-006');
  });
});
