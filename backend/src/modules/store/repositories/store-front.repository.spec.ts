/**
 * BF53 Play Mode (2026-12-12): GET /store/front answered 500 for a Captain the NT-014 card reached, because
 * markTestDriveSeen passed a pipeline update to updateOne without `updatePipeline` (Mongoose 9 refuses it). The
 * card spec mocks the repository, so this checks the real call: the update and its options go through a real,
 * unconnected Mongoose model (it validates them when the query is built; nothing is sent to a database).
 */
import mongoose from 'mongoose';
import { StoreFrontRepository } from './store-front.repository';
import { StoreTestDriveSchema } from '../schemas/store-front.schema';

describe('StoreFrontRepository.markTestDriveSeen', () => {
  const connection = mongoose.createConnection();
  const Real = connection.model('Bf53TestDriveCheck', StoreTestDriveSchema.clone());

  afterAll(() => connection.close());

  function repoWith(updateOne: jest.Mock): StoreFrontRepository {
    return Object.assign(Object.create(StoreFrontRepository.prototype), {
      testDrives: { updateOne },
    }) as StoreFrontRepository;
  }

  it('builds a valid pipeline update (keeps the first view time) for every car', async () => {
    const calls: unknown[][] = [];
    const updateOne = jest.fn((...args: unknown[]) => {
      calls.push(structuredClone(args)); // Mongoose casts (and so changes) what it is given
      // throws "Cannot pass an array to query updates unless the `updatePipeline` option is set" without it
      Real.updateOne(...(args as Parameters<typeof Real.updateOne>));
      return Promise.resolve({ acknowledged: true });
    });
    const at = new Date('2026-12-12T12:00:00.000Z');
    const user = new mongoose.Types.ObjectId().toHexString();

    await expect(repoWith(updateOne).markTestDriveSeen(user, ['CAR_A', 'CAR_B'], at)).resolves.toBeUndefined();

    expect(calls).toHaveLength(2);
    for (const [filter, update, options] of calls) {
      expect(filter).toEqual(expect.objectContaining({ carCode: expect.any(String) }));
      expect(update).toEqual([{ $set: { seenAt: { $ifNull: ['$seenAt', at] } } }]);
      expect(options).toEqual(expect.objectContaining({ upsert: true, updatePipeline: true }));
    }
  });

  it('a pipeline update without the option is refused by this Mongoose (the 500 it fixes)', () => {
    expect(() => Real.updateOne({}, [{ $set: { seenAt: new Date() } }], { upsert: true })).toThrow(/updatePipeline/);
  });
});
