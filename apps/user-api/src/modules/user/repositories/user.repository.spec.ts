import { UserRepository } from './user.repository';

describe('UserRepository.existsByFirstName (Garage #10: names ignore case)', () => {
  const collation = jest.fn();
  const exists = jest.fn(() => ({ collation }));
  const repo = new UserRepository({ exists } as never, {} as never);

  beforeEach(() => jest.clearAllMocks());

  it('asks with the case-insensitive index collation', async () => {
    collation.mockResolvedValue({ _id: 'u1' });
    await expect(repo.existsByFirstName('zain')).resolves.toBe(true);
    expect(exists).toHaveBeenCalledWith({ firstName: 'zain' });
    expect(collation).toHaveBeenCalledWith({ locale: 'en', strength: 2 });
  });

  it('false when nobody has the name in any case', async () => {
    collation.mockResolvedValue(null);
    await expect(repo.existsByFirstName('Zain')).resolves.toBe(false);
  });
});
