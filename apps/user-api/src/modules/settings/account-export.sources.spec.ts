import { AccountExportSources } from './account-export.sources';

/** Each owner service answers its hook with its own name. */
function hook(name: string) {
  return jest.fn(async () => [name]);
}

function setup() {
  const users = {
    exportAccount: jest.fn(async () => ({ _id: 'u1' })),
    exportNameHistory: hook('users.exportNameHistory'),
  };
  const providers = { findByUserId: jest.fn(async () => []) };
  const owners = [
    users,
    providers,
    { exportRows: hook('gameSettings.exportRows') },
    { exportRows: hook('inventory.exportRows') },
    { exportLedger: hook('wallet.exportLedger') },
    { exportRows: hook('rewardGrants.exportRows') },
    { exportDailyClaims: hook('rewardProgress.exportDailyClaims') },
    { exportRows: hook('lxpBoosts.exportRows') },
    { exportRows: hook('levelProgress.exportRows') },
    { exportRows: hook('achievements.exportRows') },
    { exportRows: hook('matches.exportRows') },
    { exportTrainingBests: hook('matchSettle.exportTrainingBests') },
    { exportRows: hook('playSessions.exportRows') },
    {
      exportBids: hook('auctions.exportBids'),
      exportEscrows: hook('auctions.exportEscrows'),
    },
    { exportRows: hook('plates.exportRows') },
    { exportRows: hook('inbox.exportRows') },
    { exportRows: hook('battlePass.exportRows') },
    { exportRows: hook('liveEvents.exportRows') },
  ];
  const sources = new (
    AccountExportSources as unknown as new (
      ...args: unknown[]
    ) => AccountExportSources
  )(...owners);
  return { sources, users, providers };
}

describe('AccountExportSources (SET-14, Legal Rule 2)', () => {
  it('lists the file sections in order, each read by its owner hook', async () => {
    const { sources } = setup();
    const out: [string, unknown][] = [];
    for (const s of sources.sections()) {
      out.push([s.section, (await s.read('u1'))[0]]);
    }
    expect(out).toEqual([
      ['settings', 'gameSettings.exportRows'],
      ['name_history', 'users.exportNameHistory'],
      ['inventory', 'inventory.exportRows'],
      ['wallet_ledger', 'wallet.exportLedger'],
      ['reward_grants', 'rewardGrants.exportRows'],
      ['daily_reward_claims', 'rewardProgress.exportDailyClaims'],
      ['lxp_boosts', 'lxpBoosts.exportRows'],
      ['level_progress', 'levelProgress.exportRows'],
      ['achievement_progress', 'achievements.exportRows'],
      ['matches', 'matches.exportRows'],
      ['training_bests', 'matchSettle.exportTrainingBests'],
      ['play_sessions', 'playSessions.exportRows'],
      ['plate_bids', 'auctions.exportBids'],
      ['plate_escrows', 'auctions.exportEscrows'],
      ['plates', 'plates.exportRows'],
      ['inbox', 'inbox.exportRows'],
      ['battle_pass', 'battlePass.exportRows'],
      ['live_events', 'liveEvents.exportRows'],
    ]);
  });

  it('sign-in methods read type and status only, never the provider subject id', async () => {
    const { sources, providers } = setup();
    await sources.signInMethods('u1');
    expect(providers.findByUserId).toHaveBeenCalledWith('u1', {
      _id: 0,
      authType: 1,
      status: 1,
    });
  });

  it('the account row comes from the user module hook', async () => {
    const { sources, users } = setup();
    await expect(sources.account('u1')).resolves.toEqual({ _id: 'u1' });
    expect(users.exportAccount).toHaveBeenCalledWith('u1');
  });
});
