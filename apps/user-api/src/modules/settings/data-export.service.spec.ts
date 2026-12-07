import { Types } from 'mongoose';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DataExportService, sanitize } from './data-export.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

const SECTIONS = ['settings', 'inventory', 'matches'];

const NOW = new Date('2026-11-02T06:00:00Z');
const USER = new Types.ObjectId().toHexString();

function setup(over: Partial<Record<string, jest.Mock>> = {}) {
  const id = new Types.ObjectId();
  const claimed = {
    _id: id,
    userId: new Types.ObjectId(USER),
    status: 'building',
    claimedAt: NOW,
    attempts: 1,
    requestedAt: NOW,
  };
  const repo = {
    createPending: jest.fn(async () => ({ ...claimed, status: 'pending' })),
    findLatest: jest.fn(async () => null),
    findOwnedWithFile: jest.fn(async () => null),
    claimNext: jest.fn().mockResolvedValueOnce(claimed).mockResolvedValue(null),
    markReady: jest.fn(async () => true),
    markFailed: jest.fn(async () => undefined),
    release: jest.fn(async () => undefined),
    findUnnotified: jest.fn(async () => [{ ...claimed, status: 'ready' }]),
    markNotified: jest.fn(async () => undefined),
    ...over,
  };
  const read = jest.fn(async (): Promise<unknown[]> => []);
  const sources = {
    account: jest.fn(async () => ({
      _id: new Types.ObjectId(USER),
      playerId: 'SX1',
      firstName: 'Ali',
      role: 0,
      __v: 0,
    })),
    signInMethods: jest.fn(async () => [{ authType: 0, status: 1 }]),
    sections: () => SECTIONS.map((section) => ({ section, read })),
  };
  const inbox = { write: jest.fn(async () => ({ id: 'm1', created: true })) };
  const clock = { now: () => NOW };
  const service = new DataExportService(
    repo as never,
    sources as never,
    inbox as never,
    clock as never,
  );
  return { service, repo, sources, read, inbox, id };
}

describe('DataExportService (SET-14, Legal Rule 2)', () => {
  it('second request while one is open → 409 EXPORT_PENDING', async () => {
    const { service } = setup({ createPending: jest.fn(async () => null) });
    await expect(service.request(USER)).rejects.toMatchObject({
      response: { code: 'EXPORT_PENDING' },
      status: 409,
    });
  });

  it('job builds a gzip JSON file without secrets and writes the Inbox row', async () => {
    const { service, repo, inbox, id } = setup();
    await expect(service.processDue()).resolves.toEqual({
      built: 1,
      notified: 1,
    });

    const [, , file, readyAt, expiresAt] = repo.markReady.mock.calls[0];
    expect(expiresAt.getTime() - readyAt.getTime()).toBe(90 * 86_400_000);
    const json = JSON.parse(gunzipSync(file).toString('utf8'));
    expect(json.export_id).toBe(String(id));
    expect(json.account).toEqual({
      _id: USER,
      playerId: 'SX1',
      firstName: 'Ali',
    });
    expect(json.sign_in_methods).toEqual([{ method: 'google', status: 1 }]);
    for (const s of SECTIONS) expect(json[s]).toEqual([]);
    expect(json.truncated_sections).toEqual([]);

    expect(inbox.write).toHaveBeenCalledWith({
      userId: USER,
      type: InboxMessageType.DATA_EXPORT_READY,
      sourceRef: `data_export:${String(id)}`,
      vars: { export_id: String(id) },
    });
    expect(repo.markNotified).toHaveBeenCalledWith(id, NOW);
  });

  it('a failed Inbox write leaves the row unnotified for the next run', async () => {
    const { service, repo, inbox } = setup();
    inbox.write.mockRejectedValueOnce(new Error('down'));
    await expect(service.processDue()).resolves.toEqual({
      built: 1,
      notified: 0,
    });
    expect(repo.markNotified).not.toHaveBeenCalled();
  });

  it('a section over the cap is cut to the cap and listed as truncated', async () => {
    const { service, repo, read } = setup();
    read.mockImplementation(async () =>
      Array.from({ length: EXPORT_SECTION_LIMIT + 1 }, (_, i) => ({ i })),
    );
    await service.processDue();
    const json = JSON.parse(
      gunzipSync(repo.markReady.mock.calls[0][2]).toString('utf8'),
    );
    expect(json.inventory).toHaveLength(EXPORT_SECTION_LIMIT);
    expect(json.truncated_sections).toEqual(SECTIONS);
  });

  it('every section is read through its owner hook with the Captain id', async () => {
    const { service, read } = setup();
    await service.processDue();
    expect(read).toHaveBeenCalledTimes(SECTIONS.length);
    expect(read).toHaveBeenCalledWith(USER);
  });

  it('a build error releases the claim, the 3rd failure marks it failed', async () => {
    const { service, repo, sources } = setup();
    sources.account.mockRejectedValue(new Error('db'));
    await service.processDue();
    expect(repo.release).toHaveBeenCalled();

    repo.claimNext.mockResolvedValueOnce({
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(USER),
      claimedAt: NOW,
      attempts: 3,
    });
    await service.processDue();
    expect(repo.markFailed).toHaveBeenCalled();
  });

  it('download: owner + ready only', async () => {
    const id = new Types.ObjectId().toHexString();
    const { service: none } = setup();
    await expect(none.download(USER, id)).rejects.toMatchObject({
      response: { code: 'EXPORT_NOT_FOUND' },
    });

    const { service: pending } = setup({
      findOwnedWithFile: jest.fn(async () => ({ status: 'pending' })),
    });
    await expect(pending.download(USER, id)).rejects.toMatchObject({
      response: { code: 'EXPORT_NOT_READY' },
    });

    const { service: ready } = setup({
      findOwnedWithFile: jest.fn(async () => ({
        status: 'ready',
        file: gzipSync('{"a":1}'),
      })),
    });
    await expect(ready.download(USER, id)).resolves.toEqual({
      filename: `sultanx-data-${id}.json`,
      json: '{"a":1}',
    });
  });
});

describe('sanitize', () => {
  it('drops secret-like keys at any depth and stringifies ids and dates', () => {
    const oid = new Types.ObjectId();
    expect(
      sanitize({
        _id: oid,
        at: NOW,
        secretHash: 'x',
        nested: [{ refreshToken: 'y', authId: 'z', keep: 1 }],
      }),
    ).toEqual({
      _id: oid.toHexString(),
      at: NOW.toISOString(),
      nested: [{ keep: 1 }],
    });
  });
});
