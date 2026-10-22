import { readChallenge, signChallenge } from './login-challenge';

const KEY = 'test-access-token-secret';

describe('login challenge (ADM-01 new-password step)', () => {
  it('is signed, expiring and bound to the user', () => {
    const now = 1_792_650_000_000;
    const token = signChallenge('u1', KEY, 600_000, now);
    expect(readChallenge(token, KEY, now + 1_000)).toBe('u1');
    expect(readChallenge(token, KEY, now + 600_001)).toBeNull();
    expect(readChallenge(token, 'other-key', now)).toBeNull();
    const [body] = token.split('.');
    expect(readChallenge(`${body}.forged`, KEY, now)).toBeNull();
  });
});
