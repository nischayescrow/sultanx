import { userSearchPaging } from './user-search-paging';

describe('userSearchPaging (P0.2.7.4)', () => {
  it('keeps valid paging', () => {
    expect(userSearchPaging(20, 3)).toEqual({ limit: 20, page: 3 });
    expect(userSearchPaging('20', '3')).toEqual({ limit: 20, page: 3 });
  });

  it('falls back to page 1 x 100 like before (incl. the shipped "20}")', () => {
    const fallbacks: [unknown, unknown][] = [
      [undefined, undefined],
      ['20}', '1'],
      [Number('20}'), 2],
      [0, 1],
      [-5, 1],
      [10, 0],
      [2.5, 1],
    ];
    for (const [limit, page] of fallbacks) {
      expect(userSearchPaging(limit, page)).toEqual({ limit: 100, page: 1 });
    }
  });

  it('caps a huge limit or page', () => {
    expect(userSearchPaging(1_000_000, 1_000_000)).toEqual({
      limit: 100,
      page: 100,
    });
  });
});
