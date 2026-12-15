import { CrewVisibility } from './schemas/crew.schema';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import {
  CREW_CLIENT_RES_KEYS,
  parseCrewFieldQuery,
  pickCrewFields,
  UnknownCrewFieldError,
} from './crew.fields';
import { CrewDetail } from './types/crew.type';
import { PlayerRankNo, UserLiveStatus } from '../user/schemas/user.schema';

const sampleCrew = (): CrewDetail => ({
  id: 'crew-1',
  name: 'Desert Kings',
  tag: 'DKNG',
  emblemId: 1,
  visibility: CrewVisibility.PUBLIC,
  crewCode: 'CR-48213',
  memberCount: 1,
  maxMembers: 30,
  officerCount: 0,
  maxOfficers: 3,
  seasonRank: 7,
  score: 48210,
  gapToAbove: 1340,
  above: {
    rank: 6,
    name: 'Oasis Riders',
    tag: 'OASR',
    score: 49550,
  },
  contributors: [],
  myRole: CrewRole.LEADER,
  members: [
    {
      id: '1000000001',
      first_name: 'Habeeb01',
      avatar_id: 4,
      equipped_avatarFrame: 2,
      equipped_nameFrame: 1,
      equipped_title: { 12: 'Al-Amir' },
      rank_text: 'SALIK',
      rank_id: PlayerRankNo.SALIK,
      level: 18,
      role: CrewRole.LEADER,
      isMe: true,
      live_status: UserLiveStatus.ONLINE,
    },
  ],
});

describe('crew field query helpers', () => {
  it('lists every client crew response key', () => {
    expect(CREW_CLIENT_RES_KEYS).toContain('crewCode');
    expect(CREW_CLIENT_RES_KEYS).toContain('members');
    expect(CREW_CLIENT_RES_KEYS).toContain('nameRemoved');
    expect(CREW_CLIENT_RES_KEYS).toContain('emblemsOwned'); // BF53 TC-903
    expect(CREW_CLIENT_RES_KEYS).toContain('emblemsTotal');
    expect(CREW_CLIENT_RES_KEYS).toHaveLength(22);
  });

  it('accepts the M11 keys standing and crewExp (no 400)', () => {
    expect(parseCrewFieldQuery('standing,crewExp')).toEqual(
      new Set(['standing', 'crewExp']),
    );
    const full = { ...sampleCrew(), crewExp: 1200 } as CrewDetail;
    expect(pickCrewFields(full, new Set(['crewExp']))).toEqual({
      crewExp: 1200,
    });
  });

  it('parseCrewFieldQuery returns null when fields omitted or blank', () => {
    expect(parseCrewFieldQuery()).toBeNull();
    expect(parseCrewFieldQuery('')).toBeNull();
    expect(parseCrewFieldQuery('   ')).toBeNull();
  });

  it('parseCrewFieldQuery dedupes and trims tokens', () => {
    expect(parseCrewFieldQuery(' name , crewCode ,name ')).toEqual(
      new Set(['name', 'crewCode']),
    );
  });

  it('parseCrewFieldQuery rejects unknown keys', () => {
    expect(() => parseCrewFieldQuery('name,not_a_field')).toThrow(
      UnknownCrewFieldError,
    );
  });

  it('pickCrewFields returns only requested keys', () => {
    expect(pickCrewFields(sampleCrew(), new Set(['name', 'crewCode']))).toEqual(
      {
        name: 'Desert Kings',
        crewCode: 'CR-48213',
      },
    );
  });
});
