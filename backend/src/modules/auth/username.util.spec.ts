import { CHAT_FILTER_DEFAULTS } from '@/modules/config/keys/chat-filter.schema';
import { isBlockedUsername } from './username.util';

/** Chat System #9: Usernames use the same strong-word list as chat. */
describe('isBlockedUsername (Chat System #9)', () => {
  const blocked = (name: string) =>
    isBlockedUsername(CHAT_FILTER_DEFAULTS, name);

  it.each([
    'fuck',
    'FuckRider',
    'xx_shit_xx',
    'sh1t',
    'b1tch99',
    'fuuuuuck',
    'f_u_c_k',
    'a55',
    'شرموط',
    'يا_شرموط',
    'قحبة',
    'كس',
  ])('blocks %s', (name) => {
    expect(blocked(name)).toBe(true);
  });

  it.each([
    'Dickens',
    'Cocktail',
    'Hancock',
    'Classic',
    'Assassin',
    'Passenger',
    'Bassam',
    'Niger_Delta',
    'Ahmed',
    'Ali007',
    'Player#4555',
    'Guest#0000000',
    'صقر_الصحراء',
    'كسب',
    'محمد',
  ])('keeps the clean name %s', (name) => {
    expect(blocked(name)).toBe(false);
  });

  it('uses the same roots as chat: "cunt" sits inside Scunthorpe, as it does in chat', () => {
    // The list decides, not this function: trim `contains` in `chat_filter` to change it.
    expect(blocked('Scunthorpe')).toBe(true);
    expect(
      isBlockedUsername({ exact: [], contains: [], no_merge: [] }, 'Scunthorpe'),
    ).toBe(false);
  });
});
