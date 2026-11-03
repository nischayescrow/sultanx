import { AccountPurgeRegistry } from './account-purge.registry';

describe('AccountPurgeRegistry', () => {
  const ctx = { userId: 'u1', playerId: () => Promise.resolve(null) };

  it('runs the registered step with the purge context', async () => {
    const registry = new AccountPurgeRegistry();
    const hook = jest.fn().mockResolvedValue({ deletedCount: 2 });
    registry.register('crew', hook);

    await expect(registry.run('crew', ctx)).resolves.toEqual({
      deletedCount: 2,
    });
    expect(hook).toHaveBeenCalledWith(ctx);
  });

  it('a step registered twice is a startup error', () => {
    const registry = new AccountPurgeRegistry();
    registry.register('crew', jest.fn());
    expect(() => registry.register('crew', jest.fn())).toThrow(
      'registered twice',
    );
  });

  it('an unregistered step fails instead of being skipped', async () => {
    await expect(
      new AccountPurgeRegistry().run('matchmaking', ctx),
    ).rejects.toThrow('Account purge step "matchmaking" is not registered');
  });
});
