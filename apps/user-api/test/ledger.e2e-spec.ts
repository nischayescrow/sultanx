/**
 * Unified ledger storage against the development Mongo (replica set), P1 T11:
 * daily caps hold under parallel takes, idempotency keys are unique, and a
 * transaction rolls the cap take and the ledger row back together.
 * Uses random user ids (no user documents) and deletes its rows afterwards.
 */
import mongoose, { Connection, Model, Types } from 'mongoose';
import {
  DailyCounter,
  DailyCounterDocument,
  DailyCounterSchema,
} from '../src/modules/wallet/schemas/daily-counter.schema';
import {
  WalletTransaction,
  WalletTransactionDocument,
  WalletTransactionSchema,
} from '../src/modules/wallet/schemas/wallet-transaction.schema';
import { DailyCounterRepository } from '../src/modules/wallet/repositories/daily-counter.repository';
import { WalletTransactionRepository } from '../src/modules/wallet/repositories/wallet-transaction.repository';
import {
  LedgerAsset,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';

const RUN = `e2e_ledger_${Date.now().toString(36)}`;
const DAY = '2026-10-19';

describe('Ledger storage on Mongo (e2e)', () => {
  let conn: Connection;
  let counterModel: Model<DailyCounterDocument>;
  let ledgerModel: Model<WalletTransactionDocument>;
  let counters: DailyCounterRepository;
  let ledger: WalletTransactionRepository;
  const userIds: Types.ObjectId[] = [];
  const newUser = () => {
    const id = new Types.ObjectId();
    userIds.push(id);
    return id.toString();
  };

  beforeAll(async () => {
    conn = await mongoose
      .createConnection(process.env.MONGODB_URI!)
      .asPromise();
    counterModel = conn.model<DailyCounterDocument>(
      DailyCounter.name,
      DailyCounterSchema,
    );
    ledgerModel = conn.model<WalletTransactionDocument>(
      WalletTransaction.name,
      WalletTransactionSchema,
    );
    await counterModel.createIndexes();
    await ledgerModel.createIndexes();
    counters = new DailyCounterRepository(counterModel);
    ledger = new WalletTransactionRepository(ledgerModel);
  });

  afterAll(async () => {
    await counterModel.deleteMany({ userId: { $in: userIds } });
    await ledgerModel.deleteMany({ userId: { $in: userIds } });
    await conn.close();
  });

  const row = (userId: string, key: string) => ({
    userId,
    currency: LedgerAsset.RC,
    direction: 'CREDIT',
    amount: 3,
    balanceBefore: null,
    balanceAfter: null,
    source: WalletSource.CLUB_CHALLENGE,
    idempotencyKey: key,
    dayKey: DAY,
    capKey: 'club_rc',
    base: 3,
  });

  it('20 parallel takes of 2 against a cap of 30 take exactly 30', async () => {
    const userId = newUser();
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        counters.take('club_rc', userId, DAY, 2, 30),
      ),
    );
    expect(results.reduce((s, r) => s + r.taken, 0)).toBe(30);
    expect(await counters.read('club_rc', userId, DAY)).toBe(30);
  });

  it('29/30 + 3 takes 1', async () => {
    const userId = newUser();
    await counters.take('club_rc', userId, DAY, 29, 30);
    await expect(counters.take('club_rc', userId, DAY, 3, 30)).resolves.toEqual(
      {
        taken: 1,
        total: 30,
      },
    );
  });

  it('rejects a second row with the same idempotency key', async () => {
    const userId = newUser();
    await ledger.create(row(userId, `${RUN}:dup`));
    await expect(
      ledger.create(row(userId, `${RUN}:dup`)),
    ).rejects.toMatchObject({
      code: 11000,
    });
  });

  it('rolls back the cap take and the row when the transaction throws', async () => {
    const userId = newUser();
    await expect(
      ledger.runInTransaction(async (session) => {
        await counters.take('club_rc', userId, DAY, 3, 30, session);
        await ledger.create(row(userId, `${RUN}:tx`), session);
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');

    expect(await counters.read('club_rc', userId, DAY)).toBe(0);
    await expect(ledger.findByIdempotencyKey(`${RUN}:tx`)).resolves.toBeNull();
  });

  it('pages the ledger newest first by cursor', async () => {
    const userId = newUser();
    for (let i = 0; i < 5; i++)
      await ledger.create(row(userId, `${RUN}:p${i}`));
    const first = await ledger.listLedger(userId, {
      asset: LedgerAsset.RC,
      limit: 3,
    });
    const second = await ledger.listLedger(userId, {
      asset: LedgerAsset.RC,
      limit: 3,
      cursor: String(first[2]._id),
    });
    expect(first.map((r) => r.idempotencyKey)).toEqual([
      `${RUN}:p4`,
      `${RUN}:p3`,
      `${RUN}:p2`,
    ]);
    expect(second.map((r) => r.idempotencyKey)).toEqual([
      `${RUN}:p1`,
      `${RUN}:p0`,
    ]);
  });
});
