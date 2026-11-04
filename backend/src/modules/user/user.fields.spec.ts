import {
  parseUserFieldQuery,
  pickUserFields,
  UnknownUserFieldError,
  USER_CLIENT_RES_KEYS,
} from './user.fields';
import { UserDocType } from './types/user.type';
import { PlayerRankNo, UserLiveStatus } from './schemas/user.schema';

const sampleUser = (): UserDocType => ({
  id: '1000000001',
  first_name: 'Test',
  last_name: 'User',
  picture: null,
  totalCoins: 100,
  totalTickets: 5,
  totalRc: 0,
  totalRg: 0,
  totalXp: 250,
  totalDriftScore: 1000,
  rank_text: 'Salik',
  rank_id: PlayerRankNo.SALIK,
  level: 2,
  level_target: 200,
  currentBase_XP: 100,
  xpFillImage_Percentage: 0.5,
  tutorial_progress: 1,
  live_status: UserLiveStatus.OFFLINE,
});

describe('user field query helpers', () => {
  it('lists every client user response key', () => {
    expect(USER_CLIENT_RES_KEYS).toContain('id');
    expect(USER_CLIENT_RES_KEYS).toContain('currentBase_XP');
    expect(USER_CLIENT_RES_KEYS).toContain('showLinkPrompt');
    expect(USER_CLIENT_RES_KEYS).toContain('selected_mode');
    expect(USER_CLIENT_RES_KEYS).toHaveLength(22);
  });

  it('parseUserFieldQuery returns null when fields omitted or blank', () => {
    expect(parseUserFieldQuery()).toBeNull();
    expect(parseUserFieldQuery('')).toBeNull();
    expect(parseUserFieldQuery('   ')).toBeNull();
  });

  it('parseUserFieldQuery dedupes and trims tokens', () => {
    expect(parseUserFieldQuery(' level , totalCoins ,level ')).toEqual(
      new Set(['level', 'totalCoins']),
    );
  });

  it('parseUserFieldQuery rejects unknown keys', () => {
    expect(() => parseUserFieldQuery('level,not_a_field')).toThrow(
      UnknownUserFieldError,
    );
  });

  it('pickUserFields returns only requested keys', () => {
    expect(
      pickUserFields(sampleUser(), new Set(['level', 'totalCoins', 'rank_text'])),
    ).toEqual({
      level: 2,
      totalCoins: 100,
      rank_text: 'Salik',
    });
  });
});
