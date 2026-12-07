import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { GUEST_LINK_PROMPT_MATCHES, linkPromptState } from './link-prompt';

describe('linkPromptState (Authentication R5, APP-11)', () => {
  const guest = [AuthType.GUEST];

  it('uses the 10-match threshold', () => {
    expect(GUEST_LINK_PROMPT_MATCHES).toBe(10);
  });

  it('guest at 9 completed matches: no prompt', () => {
    expect(linkPromptState(guest, 9, null)).toEqual({
      completedMatches: 9,
      accountLinked: false,
      showLinkPrompt: false,
    });
  });

  it('guest at the 10th completed match: prompt', () => {
    expect(linkPromptState(guest, 10, null).showLinkPrompt).toBe(true);
    expect(linkPromptState(guest, 25, undefined).showLinkPrompt).toBe(true);
  });

  it('after dismiss: no prompt', () => {
    expect(linkPromptState(guest, 10, new Date()).showLinkPrompt).toBe(false);
    expect(
      linkPromptState(guest, 10, '2026-10-21T00:00:00.000Z').showLinkPrompt,
    ).toBe(false);
  });

  it.each([
    ['Google', [AuthType.GOOGLE]],
    ['Apple', [AuthType.APPLE]],
    ['Google + Apple', [AuthType.GOOGLE, AuthType.APPLE]],
  ])('linked account (%s): never', (_label, providers) => {
    const state = linkPromptState(providers, 50, null);
    expect(state.accountLinked).toBe(true);
    expect(state.showLinkPrompt).toBe(false);
  });

  it('missing counter on a pre-M02 user reads as 0', () => {
    expect(linkPromptState(guest, undefined, null)).toEqual({
      completedMatches: 0,
      accountLinked: false,
      showLinkPrompt: false,
    });
  });
});
