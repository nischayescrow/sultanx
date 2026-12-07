import { hasErrorOn, validateDto } from '@/test-utils/dto-validation';
import { ClaimMissionDto } from './claim-mission.dto';

describe('ClaimMissionDto (P0.2.7.4)', () => {
  it('accepts a whole mission id', async () => {
    expect(await validateDto(ClaimMissionDto, { missionId: 101 })).toHaveLength(
      0,
    );
  });

  it('rejects a missing, text, fractional or negative id', async () => {
    for (const body of [
      {},
      { missionId: '101' },
      { missionId: 1.5 },
      { missionId: -1 },
    ]) {
      const errors = await validateDto(ClaimMissionDto, body);
      expect(hasErrorOn(errors, 'missionId')).toBe(true);
    }
  });
});
