import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ClaimRewardDto } from './claim-reward.dto';

const parse = async (plain: Record<string, unknown>) => {
  const dto = plainToInstance(ClaimRewardDto, plain);
  return { dto, errors: await validate(dto) };
};

describe('ClaimRewardDto (P0.2.7.4 isBumper)', () => {
  it('reads the query strings the Unity client sends', async () => {
    expect((await parse({ isBumper: 'true' })).dto.isBumper).toBe(true);
    expect((await parse({ isBumper: 'false' })).dto.isBumper).toBe(false);
    expect((await parse({ isBumper: 'False' })).dto.isBumper).toBe(false);
  });

  it('accepts a JSON boolean (POST body) or nothing', async () => {
    expect((await parse({ isBumper: true })).errors).toHaveLength(0);
    const empty = await parse({});
    expect(empty.errors).toHaveLength(0);
    expect(empty.dto.isBumper).toBeUndefined();
  });

  it('rejects anything else instead of reading it as "not bumper"', async () => {
    for (const bad of ['yes', '1', '', 1, 'null']) {
      expect((await parse({ isBumper: bad })).errors).toHaveLength(1);
    }
  });
});
