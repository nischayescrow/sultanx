import { AccountPurgeService } from './account-purge.service';
import {
  ACCOUNT_IDENTITY_ROWS,
  ACCOUNT_RECORD_ROWS,
  ACCOUNT_STATE_ROWS,
} from './account-data.tables';
import type { AccountPrivacy } from '../../config/keys/account-privacy.schema';

const USER = '665f00000000000000000001';

function setup(mode: AccountPrivacy['deletion_mode']) {
  const repo = {
    deleteOwned: jest.fn(async () => undefined),
    findUser: jest.fn(async () => ({ playerId: 'SX42' })),
    anonymiseMatchHistory: jest.fn(async () => 1),
  };
  const config = {
    get: jest.fn(async () => ({
      deletion_mode: mode,
      viewer_list_default: null,
    })),
  };
  const redis = { delPattern: jest.fn(async () => undefined) };
  const service = new AccountPurgeService(
    repo as never,
    config as never,
    redis as never,
  );
  return { service, repo, redis };
}

describe('AccountPurgeService (G03 carry-in, OI-019)', () => {
  it('account-state deletes per-account state under every policy', async () => {
    const { service, repo } = setup(null);
    await service.purgeState(USER);
    expect(repo.deleteOwned).toHaveBeenCalledWith(ACCOUNT_STATE_ROWS, USER);
  });

  it('no decision stored → keeps every record (status quo)', async () => {
    const { service, repo } = setup(null);
    await expect(service.purgeRecords(USER)).resolves.toBe('kept');
    expect(repo.deleteOwned).not.toHaveBeenCalled();
    expect(repo.anonymiseMatchHistory).not.toHaveBeenCalled();
  });

  it("'anonymise' strips Match History identity and name history only", async () => {
    const { service, repo } = setup('anonymise');
    await expect(service.purgeRecords(USER)).resolves.toBe('anonymised');
    expect(repo.anonymiseMatchHistory).toHaveBeenCalledWith(
      [USER, 'SX42'],
      'Deleted Captain',
    );
    expect(repo.deleteOwned).toHaveBeenCalledWith(ACCOUNT_IDENTITY_ROWS, USER);
    expect(repo.deleteOwned).not.toHaveBeenCalledWith(
      ACCOUNT_RECORD_ROWS,
      USER,
    );
  });

  it("'purge' also deletes ledgers, telemetry and reports", async () => {
    const { service, repo } = setup('purge');
    await expect(service.purgeRecords(USER)).resolves.toBe('purged');
    expect(repo.deleteOwned).toHaveBeenCalledWith(ACCOUNT_RECORD_ROWS, USER);
  });

  it('Redis sweep covers every key with the user id', async () => {
    const { service, redis } = setup(null);
    await service.sweepRedis(USER);
    expect(redis.delPattern).toHaveBeenCalledWith(`*${USER}*`);
  });
});
