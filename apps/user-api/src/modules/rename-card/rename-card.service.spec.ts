import { RenameCardService, RENAME_PACK_UNKNOWN } from './rename-card.service';
import { RENAME_CARD_PACKS, renamePack } from './rename-card.rules';
import { RenameCardSource } from './schemas/rename-card-credit.schema';

describe('M21 · STO-27 Rename Card packs (Store Catalog #5)', () => {
  const USER = '64b000000000000000000001';
  const purchase = { spend: jest.fn() };
  const stack = { add: jest.fn(), count: jest.fn() };
  const wallet = { getBalances: jest.fn() };
  let service: RenameCardService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new RenameCardService(
      purchase as never,
      stack as never,
      wallet as never,
    );
    stack.count.mockResolvedValue(1);
    wallet.getBalances.mockResolvedValue({
      data: { totalRc: 40, totalRg: 1000 },
    });
    stack.add.mockResolvedValue(true);
  });

  it('the GDD ladder: 1 card 250 RG, 3 cards 600 RG, 5 cards 900 RG', () => {
    expect(RENAME_CARD_PACKS).toEqual([
      { cards: 1, priceRg: 250 },
      { cards: 3, priceRg: 600 },
      { cards: 5, priceRg: 900 },
    ]);
    expect(renamePack(2)).toBeNull();
  });

  it('GET /rename-cards: server prices, cards held, RG balance', async () => {
    stack.count.mockResolvedValue(2);
    const v = await service.view(USER);
    expect(v.packs.map((p) => [p.cards, p.price_rg, p.sku])).toEqual([
      [1, 250, 'rename:1'],
      [3, 600, 'rename:3'],
      [5, 900, 'rename:5'],
    ]);
    expect(v).toMatchObject({ rename_cards: 2, rg: 1000 });
  });

  it('an unknown pack size is refused before any spend', async () => {
    await expect(service.buy(USER, 2, 'key-00000001')).rejects.toMatchObject({
      response: { code: RENAME_PACK_UNKNOWN },
    });
    expect(purchase.spend).not.toHaveBeenCalled();
  });

  it('buys with RG at list price and adds the cards to the stack on the purchase session', async () => {
    const session = { id: 'tx' };
    purchase.spend.mockImplementation(
      async (_draft: unknown, apply: (s: unknown) => Promise<unknown>) => {
        const granted = await apply(session);
        expect(granted).toEqual([
          {
            itemCode: 'RNC-001',
            assetType: 'rename_card',
            assetId: 0,
            kit: false,
          },
        ]);
        return { order: { _id: 'ord1' }, created: true };
      },
    );
    stack.count.mockResolvedValue(4);
    const res = await service.buy(USER, 3, 'key-00000003');

    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER,
        key: 'key-00000003',
        sku: 'rename:3',
        kind: 'rename_card',
        itemCode: 'RNC-001',
        currency: 'RG',
        listPrice: 600,
        price: 600,
        deal: null,
      }),
      expect.any(Function),
    );
    expect(stack.add).toHaveBeenCalledWith(
      {
        userId: USER,
        qty: 3,
        source: RenameCardSource.STORE,
        ref: `store:${USER}:key-00000003`,
      },
      session,
    );
    expect(res).toEqual({
      orderId: 'ord1',
      replay: false,
      cards: 3,
      price_rg: 600,
      rename_cards: 4,
      balances: { rc: 40, rg: 1000 },
    });
  });

  it('a retry with the same key is a replay: the stack does not move', async () => {
    purchase.spend.mockResolvedValue({
      order: { _id: 'ord1' },
      created: false,
    });
    const res = await service.buy(USER, 1, 'key-00000001');
    expect(res.replay).toBe(true);
    expect(stack.add).not.toHaveBeenCalled();
  });
});
