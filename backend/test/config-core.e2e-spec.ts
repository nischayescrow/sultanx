/**
 * Config core against the development Mongo (replica set): activation is
 * atomic and at most one version per key is ever active (P1 T07).
 * Uses throwaway keys `e2e_cfg_*` and deletes them afterwards. No Redis.
 */
import mongoose, { Connection, Model, Types } from 'mongoose';
import {
  ConfigEntry,
  ConfigEntryDocument,
  ConfigEntrySchema,
} from '../src/modules/config/schemas/config-entry.schema';
import { ConfigEntryRepository } from '../src/modules/config/repositories/config-entry.repository';
import { ConfigEntryStatus } from '../src/modules/config/types/config.types';

const KEY_PREFIX = `e2e_cfg_${Date.now().toString(36)}`;

describe('Config entries on Mongo (e2e)', () => {
  let conn: Connection;
  let model: Model<ConfigEntryDocument>;
  let repo: ConfigEntryRepository;
  const previousTx = process.env.MONGO_TRANSACTIONS;
  let n = 0;
  const newKey = () => `${KEY_PREFIX}_${++n}`;

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    conn = await mongoose
      .createConnection(process.env.MONGODB_URI!)
      .asPromise();
    model = conn.model<ConfigEntryDocument>(
      ConfigEntry.name,
      ConfigEntrySchema,
    );
    await model.createIndexes();
    repo = new ConfigEntryRepository(model);
  });

  afterAll(async () => {
    await model.collection.deleteMany({ key: { $regex: `^${KEY_PREFIX}` } });
    await conn.close();
    process.env.MONGO_TRANSACTIONS = previousTx;
  });

  const statuses = async (key: string) =>
    (await model.find({ key }).sort({ version: 1 }).lean()).map((r) => [
      r.version,
      r.status,
    ]);

  it('activates a draft and retires the previous version', async () => {
    const key = newKey();
    await repo.insertSeed(key, { a: 1 }, new Date());
    const draft = await repo.insertDraft({ key, payload: { a: 2 } });

    const result = await repo.activate({
      key,
      version: draft.version,
      at: new Date(),
    });

    expect(result.previous?.version).toBe(1);
    expect(result.current.version).toBe(2);
    expect(await statuses(key)).toEqual([
      [1, ConfigEntryStatus.RETIRED],
      [2, ConfigEntryStatus.ACTIVE],
    ]);
  });

  it('rolls back the retire step when the activate step fails', async () => {
    const key = newKey();
    await repo.insertSeed(key, { a: 1 }, new Date());
    await repo.insertDraft({ key, payload: { a: 2 } });

    const real = model.findOneAndUpdate.bind(model);
    let calls = 0;
    const spy = jest.spyOn(model, 'findOneAndUpdate').mockImplementation(((
      ...args: Parameters<typeof real>
    ) => {
      calls++;
      if (calls === 2) {
        return { lean: () => Promise.reject(new Error('boom')) };
      }
      return real(...args);
    }) as never);

    await expect(
      repo.activate({ key, version: 2, at: new Date() }),
    ).rejects.toThrow('boom');
    spy.mockRestore();

    expect(await statuses(key)).toEqual([
      [1, ConfigEntryStatus.ACTIVE],
      [2, ConfigEntryStatus.DRAFT],
    ]);
  });

  it('never leaves two active versions when activations race', async () => {
    const key = newKey();
    await repo.insertSeed(key, { a: 1 }, new Date());
    await repo.insertDraft({ key, payload: { a: 2 } });
    await repo.insertDraft({ key, payload: { a: 3 } });

    await Promise.allSettled([
      repo.activate({ key, version: 2, at: new Date() }),
      repo.activate({ key, version: 3, at: new Date() }),
    ]);

    const active = await model.countDocuments({
      key,
      status: ConfigEntryStatus.ACTIVE,
    });
    expect(active).toBe(1);
  });

  it('rejects a second active row at the index level', async () => {
    const key = newKey();
    await repo.insertSeed(key, { a: 1 }, new Date());
    await expect(
      model.create({
        key,
        version: 2,
        status: ConfigEntryStatus.ACTIVE,
        payload: {},
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('keeps an empty payload ({}), e.g. `flags` with no flags', async () => {
    const key = newKey();
    await repo.insertSeed(key, {}, new Date());
    expect((await repo.findActive(key))?.payload).toEqual({});
  });

  it('T35: approves a draft (not the active row) and lists history newest first', async () => {
    const key = newKey();
    await repo.insertSeed(key, { a: 1 }, new Date());
    const draft = await repo.insertDraft({ key, payload: { a: 2 } });
    const approver = new Types.ObjectId().toHexString();

    expect(
      await repo.approve({
        key,
        version: 1,
        approvedBy: approver,
        reason: 'x',
        at: new Date(),
      }),
    ).toBeNull();
    const approved = await repo.approve({
      key,
      version: draft.version,
      approvedBy: approver,
      reason: 'LEAD sign-off',
      at: new Date(),
    });
    expect(String(approved?.approvedBy)).toBe(approver);
    expect(approved?.approvalReason).toBe('LEAD sign-off');

    const { rows, total } = await repo.history(key, { limit: 10, skip: 0 });
    expect(total).toBe(2);
    expect(rows.map((r) => [r.version, r.status])).toEqual([
      [2, ConfigEntryStatus.DRAFT],
      [1, ConfigEntryStatus.ACTIVE],
    ]);
    expect((await repo.findDrafts(key)).map((r) => r.version)).toEqual([2]);
  });
});
