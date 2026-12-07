import { Types } from 'mongoose';
import { ECONOMY_DEFAULTS } from '../config/keys/economy.schema';
import { LEVEL_REWARDS_DEFAULTS } from '../config/keys/level-rewards.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { WalletSource } from '../wallet/types/wallet.type';
import type {
  RewardGrantInsert,
  RewardGrantRow,
} from './repositories/reward-grant.repository';
import {
  RewardGrantItemStatus,
  RewardGrantKind,
  RewardGrantStatus,
} from './schemas/reward-grant.schema';
import { RewardGrantService } from './reward-grant.service';
import { LevelRewardService, levelUpKey } from './level-reward.service';

const USER = new Types.ObjectId().toHexString();

/** Unique grantKey, like the real index. */
class MemoryGrantRepo {
  rows = new Map<string, RewardGrantRow>();
  async insertPending(data: RewardGrantInsert) {
    const existing = this.rows.get(data.grantKey);
    if (existing) return { row: structuredClone(existing), inserted: false };
    const row = {
      _id: new Types.ObjectId().toHexString(),
      userId: data.userId,
      kind: data.kind,
      grantKey: data.grantKey,
      status: RewardGrantStatus.PENDING,
      rc:
        data.rcBase !== null
          ? { base: data.rcBase, granted: null, prosperityIndex: null, transactionId: null }
          : null,
      item: data.itemCode
        ? { itemCode: data.itemCode, status: RewardGrantItemStatus.PENDING, assetType: null, assetId: null }
        : null,
      meta: data.meta,
    } as unknown as RewardGrantRow;
    this.rows.set(data.grantKey, row);
    return { row: structuredClone(row), inserted: true };
  }
  async hasItem(userId: string, itemCode: string, exceptKey: string) {
    return [...this.rows.values()].some(
      (r) =>
        String(r.userId) === userId &&
        r.grantKey !== exceptKey &&
        r.item?.itemCode === itemCode &&
        [RewardGrantItemStatus.GRANTED, RewardGrantItemStatus.PENDING_CATALOG].includes(
          r.item.status,
        ),
    );
  }
  private byId(id: unknown) {
    return [...this.rows.values()].find((r) => String(r._id) === String(id))!;
  }
  async setRc(id: unknown, rc: RewardGrantRow['rc']) {
    this.byId(id).rc = rc;
  }
  async setItem(id: unknown, item: RewardGrantRow['item']) {
    this.byId(id).item = item;
  }
  async complete(id: unknown) {
    const row = this.byId(id);
    row.status = RewardGrantStatus.COMPLETE;
    return structuredClone(row);
  }
}

function setup(
  catalog: Record<string, { assetType: AssetType; assetId: number }> = {},
  owned: number[] = [],
  renameCards?: { add: jest.Mock },
) {
  const repo = new MemoryGrantRepo();
  const ledger = new Map<string, Record<string, unknown>>();
  const wallet = {
    grant: jest.fn(async (p: Record<string, unknown>) => {
      const key = p.idempotencyKey as string;
      if (!ledger.has(key)) ledger.set(key, p);
      return { transactionId: `trx:${key}`, granted: p.amount, prosperityIndex: 1 };
    }),
  };
  const assetData = {
    findActiveByItemCodes: jest.fn(async (codes: string[]) =>
      codes.flatMap((c) =>
        catalog[c] ? [{ ...catalog[c], assetName: { en: c }, description: null }] : [],
      ),
    ),
  };
  const gameDataTrxn = { grantInventoryCredits: jest.fn(async () => {}) };
  const inventory = {
    findByUserIdMongoDoc: jest.fn(async () => ({
      ownTitles: owned.map((assetId) => ({ assetId })),
    })),
  };
  const grants = new RewardGrantService(
    repo as never,
    wallet as never,
    assetData as never,
    gameDataTrxn as never,
    inventory as never,
    renameCards as never,
  );
  let table = structuredClone(LEVEL_REWARDS_DEFAULTS);
  const config = {
    get: jest.fn(async (key: string) => (key === 'economy' ? ECONOMY_DEFAULTS : table)),
  };
  const analytics = { emit: jest.fn() };
  return {
    repo,
    ledger,
    wallet,
    gameDataTrxn,
    analytics,
    grants,
    setTable: (t: typeof table) => (table = t),
    levels: new LevelRewardService(config as never, grants, analytics as never),
  };
}

describe('LevelRewardService (Level Rewards R9; M08 B4)', () => {
  it('L50: +50 RC milestone through the ledger + the L50 item, once per player and level', async () => {
    const t = setup();
    const first = await t.levels.grantLevel(USER, 50, { lxpTotal: 122_500 });
    const again = await t.levels.grantLevel(USER, 50, { lxpTotal: 122_500 });

    expect(first).toMatchObject({
      created: true,
      level: 50,
      grantKey: levelUpKey(USER, 50),
      kind: RewardGrantKind.LEVEL_UP,
      rc: { base: 50, granted: 50 },
      // Car model TBD (Open Item #2): recorded for the catalog backfill.
      item: { itemCode: 'CAR-TBD-L50', status: RewardGrantItemStatus.PENDING_CATALOG },
    });
    expect(again.created).toBe(false);
    expect(t.wallet.grant).toHaveBeenCalledTimes(1);
    expect(t.wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        asset: 'RC',
        amount: 50,
        source: WalletSource.MILESTONE,
        idempotencyKey: `level_up:${USER}:50`,
        referenceType: 'level_up',
      }),
    );
    expect(t.analytics.emit).toHaveBeenCalledTimes(1);
    expect(t.analytics.emit).toHaveBeenCalledWith({
      name: 'level_up',
      userId: USER,
      params: { level: 50, lxp_total: 122_500 },
    });
  });

  it('L12 grants the Rename Card RNC-001 as a consumable (stacks, never "already owned")', async () => {
    const t = setup({ 'RNC-001': { assetType: AssetType.PLAYER_TITLE, assetId: 901 } }, [901]);
    const grant = await t.levels.grantLevel(USER, 12);
    expect(grant.item).toMatchObject({ itemCode: 'RNC-001', status: RewardGrantItemStatus.GRANTED });
    expect(t.gameDataTrxn.grantInventoryCredits).toHaveBeenCalledWith([
      expect.objectContaining({ assetId: 901, quantity: 1, isConsumable: true }),
    ]);
    expect(grant.rc).toMatchObject({ base: 50 });
  });

  it('M21 (Maulik §40): L12 RNC-001 goes on the Rename Card stack with its grant-key audit ref, no inventory write', async () => {
    const stack = { add: jest.fn(async () => true) };
    const t = setup({}, [], stack);
    const grant = await t.levels.grantLevel(USER, 12);
    expect(grant.item).toMatchObject({ itemCode: 'RNC-001', status: RewardGrantItemStatus.GRANTED });
    expect(stack.add).toHaveBeenCalledTimes(1);
    expect(stack.add).toHaveBeenCalledWith({
      userId: USER,
      qty: 1,
      source: 'reward',
      ref: `grant:${grant.grantKey}`,
    });
    expect(t.gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    // A retry of the same level is one grant: the stack is not called again.
    await t.levels.grantLevel(USER, 12);
    expect(stack.add).toHaveBeenCalledTimes(1);
  });

  it('a real item ID set in ADM-49 is granted to inventory', async () => {
    const t = setup({ 'NFR-021': { assetType: AssetType.NAME_FRAME, assetId: 4021 } });
    const table = structuredClone(LEVEL_REWARDS_DEFAULTS);
    Object.assign(table.levels[12], { item_id: 'NFR-021', placeholder: false });
    t.setTable(table);
    const grant = await t.levels.grantLevel(USER, 13);
    expect(grant.item).toMatchObject({ itemCode: 'NFR-021', status: RewardGrantItemStatus.GRANTED, assetId: 4021 });
    expect(t.gameDataTrxn.grantInventoryCredits).toHaveBeenCalledWith([
      expect.objectContaining({ isConsumable: false }),
    ]);
  });

  it('never grants a currency/XP catalog row as an item (guard)', async () => {
    const t = setup({ 'NFR-021': { assetType: AssetType.CURRENCY, assetId: 1 } });
    const table = structuredClone(LEVEL_REWARDS_DEFAULTS);
    Object.assign(table.levels[12], { item_id: 'NFR-021', placeholder: false });
    t.setTable(table);
    const grant = await t.levels.grantLevel(USER, 13);
    // Stays owed for the catalog backfill; no coins through inventory.
    expect(grant.item?.status).toBe(RewardGrantItemStatus.PENDING_CATALOG);
    expect(t.gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    // The level-up RC still goes through the ledger.
    expect(t.wallet.grant).toHaveBeenCalledTimes(1);
  });

  it('only L2–L50 are level-ups (L1 is the start, nothing above the cap)', async () => {
    const t = setup();
    await expect(t.levels.grantLevel(USER, 1)).rejects.toThrow(/L2–L50/);
    await expect(t.levels.grantLevel(USER, 51)).rejects.toThrow(/L2–L50/);
    expect(t.wallet.grant).not.toHaveBeenCalled();
  });
});
