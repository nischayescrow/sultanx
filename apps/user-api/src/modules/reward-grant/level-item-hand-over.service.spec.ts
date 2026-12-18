import { Types } from 'mongoose';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { LEVEL_REWARDS_DEFAULTS } from '../config/keys/level-rewards.schema';
import type { RewardGrantRow } from './repositories/reward-grant.repository';
import {
  RewardGrantItemStatus,
  RewardGrantKind,
  RewardGrantStatus,
} from './schemas/reward-grant.schema';
import {
  HAND_OVER_BATCH,
  HAND_OVER_RETRY_MS,
  LevelItemHandOverService,
} from './level-item-hand-over.service';
import { levelUpKey } from './level-reward.service';
import { RewardGrantService } from './reward-grant.service';

const user = () => new Types.ObjectId().toHexString();
type Meta = {
  level: number;
  handOver?: { from: string; at: Date; done: boolean; tries?: number };
};
const metaOf = (row: RewardGrantRow) => row.meta as unknown as Meta;
const copy = (r: RewardGrantRow) =>
  structuredClone({ ...r, _id: String(r._id) }) as unknown as RewardGrantRow;

/** RewardGrantRepository semantics, in memory. */
class MemoryGrantRepo {
  rows: RewardGrantRow[] = [];
  private at(id: unknown) {
    return this.rows.find((r) => String(r._id) === String(id))!;
  }
  /** A Captain who reached `level` while its item was a stand-in. */
  waiting(userId: string, level: number, rc = true) {
    const row = {
      _id: new Types.ObjectId(),
      userId,
      kind: RewardGrantKind.LEVEL_UP,
      grantKey: levelUpKey(userId, level),
      status: RewardGrantStatus.COMPLETE,
      rc: rc
        ? { base: 50, granted: 50, prosperityIndex: 1, transactionId: 't' }
        : null,
      item: {
        itemCode: `OLD-TBD-L${level}`,
        status: RewardGrantItemStatus.PENDING_CATALOG,
        assetType: null,
        assetId: null,
      },
      meta: { level },
    } as unknown as RewardGrantRow;
    this.rows.push(row);
    return row;
  }
  async findWaitingLevels(levels: number[], limit: number) {
    return this.rows
      .filter(
        (r) =>
          r.item?.status === RewardGrantItemStatus.PENDING_CATALOG &&
          levels.includes(metaOf(r).level),
      )
      .sort((a, b) => metaOf(a).level - metaOf(b).level)
      .slice(0, limit)
      .map(copy);
  }
  async findUnfinishedHandOvers(before: Date) {
    return this.rows
      .filter((r) => {
        const h = metaOf(r).handOver;
        return h?.done === false && h.at < before;
      })
      .map(copy);
  }
  async startHandOver(id: unknown, itemCode: string, at: Date) {
    const row = this.at(id);
    if (row.item?.status !== RewardGrantItemStatus.PENDING_CATALOG) return null;
    metaOf(row).handOver = { from: row.item.itemCode, at, done: false };
    row.status = RewardGrantStatus.PENDING;
    row.item = {
      itemCode,
      status: RewardGrantItemStatus.PENDING,
      assetType: null,
      assetId: null,
    };
    return copy(row);
  }
  async setItem(id: unknown, item: RewardGrantRow['item']) {
    this.at(id).item = item;
  }
  async complete(id: unknown) {
    this.at(id).status = RewardGrantStatus.COMPLETE;
  }
  async finishHandOver(id: unknown) {
    metaOf(this.at(id)).handOver!.done = true;
  }
  async postponeHandOver(id: unknown, at: Date) {
    const h = metaOf(this.at(id)).handOver;
    if (h && !h.done) Object.assign(h, { at, tries: (h.tries ?? 0) + 1 });
  }
  async cancelHandOver(id: unknown) {
    const row = this.at(id);
    row.status = RewardGrantStatus.COMPLETE;
    row.item!.status = RewardGrantItemStatus.PENDING_CATALOG;
    delete metaOf(row).handOver;
  }
  async hasItem() {
    return false;
  }
}

type Catalog = Record<string, { assetType: AssetType; assetId: number }>;
const frame = (assetId: number) => ({
  assetType: AssetType.NAME_FRAME,
  assetId,
});

function setup(
  items: Record<number, string>,
  catalog: Catalog = { 'NFR-028': frame(4028) },
) {
  const repo = new MemoryGrantRepo();
  const owned = new Map<string, { assetId: number; source?: string }[]>();
  const given: string[] = [];
  const clock = { time: Date.parse('2027-01-05T10:00:00Z') };
  const wallet = { grant: jest.fn() };
  const assetData = {
    findActiveByItemCodes: jest.fn(async (codes: string[]) =>
      codes.flatMap((c) =>
        catalog[c]
          ? [
              {
                ...catalog[c],
                metaData: { itemCode: c },
                assetName: { en: c },
                description: null,
              },
            ]
          : [],
      ),
    ),
  };
  const gameDataTrxn = {
    grantInventoryCredits: jest.fn(
      async ([p]: { _id: string; userId: string; assetId: number }[]) => {
        const list = owned.get(p.userId) ?? [];
        owned.set(p.userId, list);
        if (list.some((a) => a.assetId === p.assetId)) return;
        list.push({ assetId: p.assetId });
        given.push(`${p.userId}:${p.assetId}`);
      },
    ),
  };
  const inventory = {
    findByUserIdMongoDoc: async (id: string) => ({
      ownNameFrames: owned.get(id) ?? [],
    }),
  };
  const messages = new Map<string, { vars: Record<string, unknown> }>();
  const inbox = {
    write: jest.fn(
      async (m: {
        userId: string;
        sourceRef: string;
        vars: Record<string, unknown>;
      }) => {
        const key = `${m.userId}|${m.sourceRef}`;
        const created = !messages.has(key);
        if (created) messages.set(key, m);
        return { id: key, created };
      },
    ),
  };
  const table = structuredClone(LEVEL_REWARDS_DEFAULTS).levels;
  for (const [level, item_id] of Object.entries(items)) {
    Object.assign(table[Number(level) - 1], { item_id, placeholder: false });
  }
  const grants = new RewardGrantService(
    repo as never,
    wallet as never,
    assetData as never,
    gameDataTrxn as never,
    inventory as never,
  );
  const instance = () =>
    new LevelItemHandOverService(
      { table: async () => table } as never,
      grants,
      assetData as never,
      inbox as never,
      { now: () => new Date(clock.time) } as never,
    );
  return {
    repo,
    owned,
    given,
    clock,
    wallet,
    catalog,
    gameDataTrxn,
    inbox,
    messages,
    instance,
    svc: instance(),
  };
}

describe('LevelItemHandOverService (Level Rewards #14)', () => {
  it('a level gets its item: every Captain already there gets it once, with NT-042 and no RC', async () => {
    const t = setup({ 5: 'NFR-028' });
    const [a, b] = [user(), user()];
    t.repo.waiting(a, 5);
    t.repo.waiting(b, 5);
    const other = t.repo.waiting(a, 6);

    expect(await t.svc.run()).toBe(2);
    expect(await t.svc.run()).toBe(0);

    expect(t.given.sort()).toEqual([`${a}:4028`, `${b}:4028`].sort());
    expect(t.wallet.grant).not.toHaveBeenCalled();
    expect(t.repo.rows[0]).toMatchObject({
      status: RewardGrantStatus.COMPLETE,
      rc: { base: 50, granted: 50 },
      item: {
        itemCode: 'NFR-028',
        status: RewardGrantItemStatus.GRANTED,
        assetId: 4028,
      },
      meta: { level: 5, handOver: { from: 'OLD-TBD-L5', done: true } },
    });
    expect(other.item?.status).toBe(RewardGrantItemStatus.PENDING_CATALOG);
    expect(t.inbox.write).toHaveBeenCalledTimes(2);
    expect(t.inbox.write).toHaveBeenCalledWith({
      userId: a,
      type: 'level_reward',
      sourceRef: `level_reward:${String(t.repo.rows[0]._id)}`,
      vars: {
        level: 5,
        item_name: expect.any(String) as string,
        item_code: 'NFR-028',
      },
    });
  });

  it('L1 too (the start level, no RC row)', async () => {
    const t = setup({ 1: 'NFR-028' });
    t.repo.waiting(user(), 1, false);
    expect(await t.svc.run()).toBe(1);
    expect(t.repo.rows[0].rc).toBeNull();
    expect(t.wallet.grant).not.toHaveBeenCalled();
  });

  it('nothing moves while the level has a stand-in, or the catalog has no such item', async () => {
    const t = setup({ 5: 'NFR-028' }, {});
    t.repo.waiting(user(), 5);
    t.repo.waiting(user(), 7);
    expect(await t.svc.run()).toBe(0);
    expect(
      t.repo.rows.every(
        (r) => r.item?.status === RewardGrantItemStatus.PENDING_CATALOG,
      ),
    ).toBe(true);
    expect(t.inbox.write).not.toHaveBeenCalled();
  });

  it('a currency row is never handed over as an item', async () => {
    const t = setup(
      { 5: 'NFR-028' },
      { 'NFR-028': { assetType: AssetType.CURRENCY, assetId: 1 } },
    );
    t.repo.waiting(user(), 5);
    expect(await t.svc.run()).toBe(0);
    expect(t.gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
  });

  it('several levels at once: one message each, lowest level first', async () => {
    const t = setup(
      { 9: 'NFR-028', 2: 'NFR-029', 5: 'NFR-030' },
      {
        'NFR-028': frame(4028),
        'NFR-029': frame(4029),
        'NFR-030': frame(4030),
      },
    );
    const a = user();
    for (const level of [9, 5, 2]) t.repo.waiting(a, level);
    expect(await t.svc.run()).toBe(3);
    expect([...t.messages.values()].map((m) => m.vars.level)).toEqual([2, 5, 9]);
  });

  it('the Captain already has the item: not given again, still told it is in the Garage', async () => {
    const t = setup({ 5: 'NFR-028' });
    const a = user();
    t.owned.set(a, [{ assetId: 4028, source: 'store' }]);
    t.repo.waiting(a, 5);
    expect(await t.svc.run()).toBe(1);
    expect(t.given).toEqual([]);
    expect(t.repo.rows[0].item?.status).toBe(
      RewardGrantItemStatus.ALREADY_OWNED,
    );
    expect(t.messages.size).toBe(1);
  });

  it('an item held on a rental only is given for good', async () => {
    const t = setup({ 5: 'NFR-028' });
    const a = user();
    t.owned.set(a, [{ assetId: 4028, source: 'rental' }]);
    t.repo.waiting(a, 5);
    await t.svc.run();
    expect(t.gameDataTrxn.grantInventoryCredits).toHaveBeenCalledTimes(1);
  });

  it('two servers at the same time: one item, one message', async () => {
    const t = setup({ 5: 'NFR-028' });
    for (let i = 0; i < 25; i++) t.repo.waiting(user(), 5);
    const runs = await Promise.all([t.instance().run(), t.instance().run()]);
    expect(runs[0] + runs[1]).toBe(25);
    expect(t.given).toHaveLength(25);
    expect(t.messages.size).toBe(25);
  });

  it('more Captains than one batch', async () => {
    const t = setup({ 5: 'NFR-028' });
    const n = HAND_OVER_BATCH * 2 + 7;
    for (let i = 0; i < n; i++) t.repo.waiting(user(), 5);
    expect(await t.svc.run()).toBe(n);
    expect(t.given).toHaveLength(n);
    expect(t.messages.size).toBe(n);
  });

  describe('the server stops halfway: a later run finishes it, once', () => {
    type T = ReturnType<typeof setup>;
    const stopped = () => Promise.reject(new Error('stopped'));
    const steps: [string, (t: T) => void][] = [
      [
        'before the item',
        (t) =>
          t.gameDataTrxn.grantInventoryCredits.mockImplementationOnce(stopped),
      ],
      [
        'before the row is updated',
        (t) => jest.spyOn(t.repo, 'setItem').mockImplementationOnce(stopped),
      ],
      [
        'before the row is complete',
        (t) => jest.spyOn(t.repo, 'complete').mockImplementationOnce(stopped),
      ],
      [
        'before the message',
        (t) => t.inbox.write.mockImplementationOnce(stopped),
      ],
      [
        'after the message',
        (t) =>
          jest.spyOn(t.repo, 'finishHandOver').mockImplementationOnce(stopped),
      ],
    ];
    it.each(steps)('%s', async (_name, stop) => {
      const t = setup({ 5: 'NFR-028' });
      const a = user();
      t.repo.waiting(a, 5);
      stop(t);
      expect(await t.svc.run()).toBe(0);

      // Not before the retry time: another server may be on it.
      t.clock.time += HAND_OVER_RETRY_MS - 1000;
      expect(await t.instance().run()).toBe(0);
      t.clock.time += 2000;
      expect(await t.instance().run()).toBe(1);
      expect(await t.instance().run()).toBe(0);

      expect(t.given).toEqual([`${a}:4028`]);
      expect(t.messages.size).toBe(1);
      expect(t.wallet.grant).not.toHaveBeenCalled();
      expect(t.repo.rows[0]).toMatchObject({
        status: RewardGrantStatus.COMPLETE,
        meta: { handOver: { done: true } },
      });
    });
  });

  it('one Captain fails: the others still get theirs', async () => {
    const t = setup({ 5: 'NFR-028' });
    for (let i = 0; i < 3; i++) t.repo.waiting(user(), 5);
    t.gameDataTrxn.grantInventoryCredits.mockRejectedValueOnce(
      new Error('no inventory'),
    );
    expect(await t.svc.run()).toBe(2);
    expect(t.given).toHaveLength(2);
    expect(t.messages.size).toBe(2);
  });

  it('the item leaves the catalog in between: the row waits again, no message', async () => {
    const t = setup({ 5: 'NFR-028' });
    t.repo.waiting(user(), 5);
    const start = t.repo.startHandOver.bind(t.repo);
    t.repo.startHandOver = async (...args) => {
      delete t.catalog['NFR-028'];
      return start(...args);
    };
    expect(await t.svc.run()).toBe(0);
    expect(t.repo.rows[0]).toMatchObject({
      status: RewardGrantStatus.COMPLETE,
      item: { status: RewardGrantItemStatus.PENDING_CATALOG },
      meta: { level: 5 },
    });
    expect(metaOf(t.repo.rows[0]).handOver).toBeUndefined();
    expect(t.inbox.write).not.toHaveBeenCalled();
  });
});
