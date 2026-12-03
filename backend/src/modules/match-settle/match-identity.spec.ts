import { Types } from 'mongoose';
import { assetRefKey } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  identityOf,
  MatchIdentityReader,
  nameRefs,
  NO_IDENTITY,
} from './match-identity';
import type { EquippedRow } from './repositories/match-identity.repository';

describe('post-match card identity (G06 result cards)', () => {
  const a = new Types.ObjectId().toHexString();
  const b = new Types.ObjectId().toHexString();
  const bot = new Types.ObjectId().toHexString();

  const row = (userId: string, o: Partial<EquippedRow> = {}): EquippedRow => ({
    userId: new Types.ObjectId(userId),
    eqpAvatar: 12,
    eqpAvatarFrame: 3,
    eqpNameFrame: 7,
    eqpTitle: 15,
    eqpCar: 4,
    eqpGlobalSkin: 1008,
    ...o,
  });

  const names = new Map([
    [assetRefKey(AssetType.PLAYER_TITLE, 15), 'Al-Muqatil'],
    [assetRefKey(AssetType.CAR_MODEL, 4), 'Falcon GT'],
  ]);

  describe('identityOf', () => {
    it('sends the equipped ids, the title and the car with their item-master names', () => {
      expect(identityOf(row(a), names)).toEqual({
        photo_id: 12,
        photo_frame_id: 3,
        name_frame_id: 7,
        title: { id: 15, name: 'Al-Muqatil' },
        car: { car_id: 4, skin_id: 1008, name: 'Falcon GT' },
      });
    });

    it('keeps 0 as a real item; an empty photo / frame is PHO-S01 / PFR-S01 (BF35), an empty name frame -1 (BF10)', () => {
      const id = identityOf(
        row(a, { eqpAvatar: 0, eqpAvatarFrame: null, eqpNameFrame: undefined }),
        names,
      );
      expect(id.photo_id).toBe(0);
      expect(id.photo_frame_id).toBe(901);
      expect(id.name_frame_id).toBe(-1);
    });

    it('no title / no car is null; a car with no skin keeps the car', () => {
      const id = identityOf(
        row(a, { eqpTitle: null, eqpCar: 9, eqpGlobalSkin: null }),
        names,
      );
      expect(id.title).toBeNull();
      expect(id.car).toEqual({ car_id: 9, skin_id: null, name: '' });
      expect(identityOf(row(a, { eqpCar: null }), names).car).toBeNull();
    });

    it('a seat with no inventory shows the blank identity', () => {
      expect(identityOf(undefined, names)).toEqual(NO_IDENTITY);
    });

    it('junk ids never reach the client as items', () => {
      const id = identityOf(
        row(a, { eqpAvatar: 'x', eqpAvatarFrame: -5, eqpTitle: 2.5 }),
        names,
      );
      expect(id.photo_id).toBe(901);
      expect(id.photo_frame_id).toBe(901);
      expect(id.title).toBeNull();
    });
  });

  it('nameRefs asks the item master once per title / car model', () => {
    const refs = nameRefs([row(a), row(b), row(bot, { eqpTitle: null })]);
    expect(refs).toEqual([
      { assetType: AssetType.PLAYER_TITLE, assetId: 15 },
      { assetType: AssetType.CAR_MODEL, assetId: 4 },
    ]);
  });

  describe('MatchIdentityReader.read', () => {
    const make = (
      equipped: (ids: string[]) => Promise<EquippedRow[]>,
      fetchAssets: () => Promise<Map<string, unknown>>,
    ) => {
      const repo = { equipped: jest.fn(equipped) };
      const assets = { fetchAssets: jest.fn(fetchAssets) };
      return {
        repo,
        assets,
        reader: new MatchIdentityReader(repo as never, assets as never),
      };
    };
    const docs = () =>
      Promise.resolve(
        new Map<string, unknown>([
          [
            assetRefKey(AssetType.PLAYER_TITLE, 15),
            { assetName: 'Al-Muqatil' },
          ],
          [assetRefKey(AssetType.CAR_MODEL, 4), { assetName: 'Falcon GT' }],
        ]),
      );

    it('reads every seat (Captains and bots) in one inventory read and one item-master read', async () => {
      const { reader, repo, assets } = make(
        () => Promise.resolve([row(a), row(bot, { eqpAvatar: null })]),
        docs,
      );
      const out = await reader.read([a, bot, a, 'not-an-id']);
      expect(repo.equipped).toHaveBeenCalledTimes(1);
      expect(repo.equipped).toHaveBeenCalledWith([a, bot]);
      expect(assets.fetchAssets).toHaveBeenCalledTimes(1);
      expect(out.get(a)?.title).toEqual({ id: 15, name: 'Al-Muqatil' });
      expect(out.get(a)?.car?.name).toBe('Falcon GT');
      expect(out.get(bot)?.photo_id).toBe(901);
      expect(out.has('not-an-id')).toBe(false);
    });

    it('a seat with no inventory row gets the blank identity', async () => {
      const { reader } = make(() => Promise.resolve([row(a)]), docs);
      const out = await reader.read([a, b]);
      expect(out.get(b)).toEqual(NO_IDENTITY);
    });

    it('never fails the result: a failed read gives every seat the blank identity', async () => {
      const { reader, assets } = make(
        () => Promise.reject(new Error('mongo down')),
        docs,
      );
      const out = await reader.read([a, b]);
      expect(out.get(a)).toEqual(NO_IDENTITY);
      expect(out.get(b)).toEqual(NO_IDENTITY);
      expect(assets.fetchAssets).not.toHaveBeenCalled();
    });

    it('a failed item-master read keeps the ids with empty names', async () => {
      const { reader } = make(
        () => Promise.resolve([row(a)]),
        () => Promise.reject(new Error('redis down')),
      );
      const out = await reader.read([a]);
      expect(out.get(a)?.title).toEqual({ id: 15, name: '' });
      expect(out.get(a)?.car).toEqual({ car_id: 4, skin_id: 1008, name: '' });
    });

    it('no seats: no reads', async () => {
      const { reader, repo } = make(() => Promise.resolve([]), docs);
      expect((await reader.read([])).size).toBe(0);
      expect(repo.equipped).not.toHaveBeenCalled();
    });
  });
});
