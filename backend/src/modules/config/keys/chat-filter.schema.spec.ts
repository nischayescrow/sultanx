import { CONFIG_REGISTRY } from './registry';
import { CHAT_FILTER_DEFAULTS, chatFilterSchema } from './chat-filter.schema';
import { UserRole } from '@/modules/user/schemas/user.schema';

const withLists = (lists: Partial<typeof CHAT_FILTER_DEFAULTS>): unknown => ({
  ...CHAT_FILTER_DEFAULTS,
  ...lists,
});

describe('chat_filter config key (Chat System R9)', () => {
  it('is registered, design-editable, and the defaults validate', () => {
    expect(CONFIG_REGISTRY.chat_filter.schema).toBe(chatFilterSchema);
    expect(CONFIG_REGISTRY.chat_filter.editors).toEqual([UserRole.DESIGN]);
    expect(chatFilterSchema.parse(CHAT_FILTER_DEFAULTS)).toEqual(
      CHAT_FILTER_DEFAULTS,
    );
  });

  it.each([
    ['a one-letter exact word', { exact: ['x'] }],
    ['a two-letter contains root', { contains: ['ab'] }],
    ['a word with no letter', { exact: ['$$$'] }],
    ['a word listed twice', { exact: ['twat', 'twat'] }],
    ['a no_merge word missing from exact', { no_merge: ['cunt'] }],
  ])('rejects %s', (_label, lists) => {
    expect(chatFilterSchema.safeParse(withLists(lists)).success).toBe(false);
  });

  it('rejects an unknown field', () => {
    expect(
      chatFilterSchema.safeParse({ ...CHAT_FILTER_DEFAULTS, regex: [] })
        .success,
    ).toBe(false);
  });
});
