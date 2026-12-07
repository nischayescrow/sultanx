import { AnalyticsUserRepository } from './analytics-user.repository';

describe('AnalyticsUserRepository.addExposure (Nischay review #3)', () => {
  const uid = '64b000000000000000000001';
  const e = { expId: 'EX-036', variant: 'B', at: new Date(0) };
  const dup = Object.assign(new Error('E11000 duplicate key'), { code: 11000 });

  it('a first-row race (11000) retries as a plain update and keeps the exposure', async () => {
    const updateOne = jest
      .fn()
      .mockRejectedValueOnce(dup)
      .mockResolvedValueOnce({ modifiedCount: 1 });
    const repo = new AnalyticsUserRepository({ updateOne } as never);
    await expect(repo.addExposure(uid, e)).resolves.toBe(true);
    expect(updateOne).toHaveBeenCalledTimes(2);
    const [filter, update, opts] = updateOne.mock.calls[1];
    expect(filter).toMatchObject({ 'exposures.expId': { $ne: 'EX-036' } });
    expect(update).toEqual({ $push: { exposures: e } });
    expect(opts).toBeUndefined();
  });

  it('11000 with the experiment already on the row: exposed before', async () => {
    const updateOne = jest
      .fn()
      .mockRejectedValueOnce(dup)
      .mockResolvedValueOnce({ modifiedCount: 0 });
    const repo = new AnalyticsUserRepository({ updateOne } as never);
    await expect(repo.addExposure(uid, e)).resolves.toBe(false);
  });

  it('other errors still throw', async () => {
    const updateOne = jest.fn().mockRejectedValueOnce(new Error('down'));
    const repo = new AnalyticsUserRepository({ updateOne } as never);
    await expect(repo.addExposure(uid, e)).rejects.toThrow('down');
    expect(updateOne).toHaveBeenCalledTimes(1);
  });
});
