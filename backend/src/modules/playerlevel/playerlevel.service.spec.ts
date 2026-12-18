import { AssetType } from '../assetData/schemas/assetData.schema';
import { ECONOMY_DEFAULTS } from '../config/keys/economy.schema';
import { LEVEL_REWARDS_DEFAULTS } from '../config/keys/level-rewards.schema';
import { PlayerlevelService } from './playerlevel.service';

/** `GET /playerlevel/findall`: BF71, Level Rewards #14 "Coming soon". */
function setup(
  items: Record<number, string>,
  catalog: Record<string, AssetType>,
) {
  const table = structuredClone(LEVEL_REWARDS_DEFAULTS);
  for (const [level, item_id] of Object.entries(items)) {
    Object.assign(table.levels[Number(level) - 1], {
      item_id,
      placeholder: false,
    });
  }
  return new PlayerlevelService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      get: async (key: string) => (key === 'economy' ? ECONOMY_DEFAULTS : table),
    } as never,
    {
      findActiveByItemCodes: async (codes: string[]) =>
        codes
          .filter((c) => catalog[c])
          .map((c) => ({ assetType: catalog[c], metaData: { itemCode: c } })),
    } as never,
  );
}

describe('PlayerlevelService · the level table', () => {
  const coming = async (svc: PlayerlevelService) =>
    (await svc.findAllFromRedis()).data
      .filter((r) => r.placeholder)
      .map((r) => r.level);

  it('49 stand-ins are coming soon; the L12 Rename Card is not', async () => {
    const levels = await coming(setup({}, {}));
    expect(levels).toHaveLength(49);
    expect(levels).not.toContain(12);
  });

  it('a real item is ready once the catalog has it', async () => {
    const svc = setup(
      { 4: 'NFR-028', 5: 'CAR-036' },
      { 'NFR-028': AssetType.NAME_FRAME },
    );
    const levels = await coming(svc);
    expect(levels).not.toContain(4);
    // set in ADM-49, not in the catalog yet: nothing arrives, so no promise
    expect(levels).toContain(5);
  });

  it('a car without its model is not ready', async () => {
    const svc = setup({ 5: 'CAR-036' }, { 'CAR-036': AssetType.CAR_SKIN });
    expect(await coming(svc)).toContain(5);
  });
});
