import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CHAT_FILTER_DEFAULTS } from '../config/keys/chat-filter.schema';
import { UserAccStatus } from '../user/schemas/user.schema';
import { PROFILE_UNAVAILABLE, ProfileService } from './profile.service';

describe('ProfileService (M09 read model)', () => {
  const SELF = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbb';

  const users = {
    findStatusByPlayerId: jest.fn(),
    findLeanById: jest.fn(),
    countRenames: jest.fn(),
    recentRenames: jest.fn(),
    isUsernameTakenBy: jest.fn(),
    renameUser: jest.fn(),
    switchUsername: jest.fn(),
    nameHistory: jest.fn(),
    lastNameSwitchAt: jest.fn(),
  };
  const inventory = { findByUserIdMongoDoc: jest.fn() };
  const assets = { fetchAssets: jest.fn() };
  const crewMembers = { findByUserId: jest.fn() };
  const crews = { findCardsByIds: jest.fn() };
  const rankState = { getClientViewForUser: jest.fn() };
  const wallet = { getFortune: jest.fn() };
  const matches = { findProfileRows: jest.fn() };
  const gameModes = { findByIdentity: jest.fn() };
  const gameSettings = { getUserLang: jest.fn() };
  const config = { getActive: jest.fn() } as {
    getActive: jest.Mock;
    get?: jest.Mock;
  };
  /** Chat System #9: serve the strong-word list (only the name tests need it). */
  const serveChatFilter = (lists: unknown = CHAT_FILTER_DEFAULTS) => {
    config.get = jest.fn(async (key: string) => {
      if (key !== 'chat_filter') throw new Error(`unexpected key ${key}`);
      return lists;
    });
  };
  const clock = {
    seasonBounds: jest.fn(),
    seasonIndex: jest.fn(),
    now: jest.fn(),
  };
  const stack = { count: jest.fn(), spend: jest.fn(), undo: jest.fn() };
  const blocks = { isBlockedBy: jest.fn() };
  const friends = { relationTo: jest.fn() };
  const garage = { selectedPlate: jest.fn(), applyVipLapse: jest.fn() };

  let service: ProfileService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new ProfileService(
      users as never,
      inventory as never,
      assets as never,
      crewMembers as never,
      crews as never,
      rankState as never,
      wallet as never,
      matches as never,
      gameModes as never,
      gameSettings as never,
      config as never,
      clock as never,
      blocks as never,
      friends as never,
      stack as never,
      garage as never,
    );
    delete config.get;
    stack.count.mockResolvedValue(1);
    stack.spend.mockResolvedValue(true);
    blocks.isBlockedBy.mockResolvedValue(false);
    users.findStatusByPlayerId.mockImplementation((pid: string) =>
      Promise.resolve(
        pid === '4829105736'
          ? { id: SELF, accStatus: UserAccStatus.ACTIVE }
          : pid === '3170582941'
            ? { id: OTHER, accStatus: UserAccStatus.ACTIVE }
            : pid === '1111111111'
              ? { id: OTHER, accStatus: UserAccStatus.BLOCKED }
              : null,
      ),
    );
    users.findLeanById.mockImplementation((id: string) =>
      Promise.resolve({
        playerId: id === SELF ? '4829105736' : '3170582941',
        firstName: id === SELF ? 'Habeeb01' : 'Zain Khalil',
        level: 27,
        totalXp: 36400,
        totalRc: 2450,
        totalRg: 160,
        liveStatus: 1,
      }),
    );
    inventory.findByUserIdMongoDoc.mockResolvedValue({
      eqpTitle: 13,
      eqpAvatar: 4,
      eqpAvatarFrame: 7,
      eqpNameFrame: 2,
      eqpCharacter: 1,
      eqpCar: 5,
      eqpGlobalSkin: 9,
    });
    assets.fetchAssets.mockResolvedValue(
      new Map([['player_title:13', { assetName: 'Al-Amir' }]]),
    );
    crewMembers.findByUserId.mockResolvedValue({ crewId: 'c1' });
    crews.findCardsByIds.mockResolvedValue([
      { id: 'c1', tag: 'DKNG', name: 'Desert Kings', emblemId: 12 },
    ]);
    rankState.getClientViewForUser.mockResolvedValue({
      player: { rank: 5, subTier: 3 },
      ranks: [
        { rank: 6, displayName: 'Salik' },
        { rank: 5, displayName: 'Saqr' },
        { rank: 4, displayName: 'Fursan' },
      ],
    });
    wallet.getFortune.mockResolvedValue(18420);
    gameSettings.getUserLang.mockResolvedValue('en');
    gameModes.findByIdentity.mockResolvedValue({ _id: 'mode1' });
    users.recentRenames.mockResolvedValue(new Map());
    clock.now.mockReturnValue(new Date('2026-11-21T12:00:00Z'));
    garage.selectedPlate.mockResolvedValue(null);
    garage.applyVipLapse.mockImplementation((_u: string, doc: unknown) =>
      Promise.resolve(doc),
    );
  });

  describe('BF53 · TC-387: a lapsed VIP Title reverts before the profile shows it', () => {
    it('the title shown is the one left after the VIP lapse revert (Garage #8)', async () => {
      const names: Record<number, string> = { 13: 'VIP', 4: 'Al-Amir' };
      assets.fetchAssets.mockImplementation(
        (keys: { assetType: string; assetId: number }[]) =>
          Promise.resolve(
            new Map(
              keys.map((k) => [
                `${k.assetType}:${k.assetId}`,
                { assetName: names[k.assetId] },
              ]),
            ),
          ),
      );
      garage.applyVipLapse.mockImplementation((_u: string, doc: object) =>
        Promise.resolve({ ...doc, eqpTitle: 4 }),
      );
      const { data } = await service.getProfile(SELF, '4829105736');
      expect(garage.applyVipLapse).toHaveBeenCalledWith(
        SELF,
        expect.objectContaining({ eqpTitle: 13 }),
      );
      expect(data.title).toEqual({ id: 4, name: 'Al-Amir' });
    });

    it('a failed revert check still shows the profile as stored', async () => {
      garage.applyVipLapse.mockRejectedValue(new Error('down'));
      const { data } = await service.getProfile(SELF, '4829105736');
      expect(data.title).toEqual({ id: 13, name: 'Al-Amir' });
    });
  });

  describe('SOC-04 Profile unavailable', () => {
    it.each(['9999999999', '12345', 'abc', '1111111111'])(
      '%s → 404 PROFILE_UNAVAILABLE',
      async (pid) => {
        const err = await service.getProfile(SELF, pid).catch((e) => e);
        expect(err).toBeInstanceOf(NotFoundException);
        expect((err as NotFoundException).getResponse()).toMatchObject({
          code: PROFILE_UNAVAILABLE,
        });
      },
    );

    it('stats of an unknown id are unavailable too', async () => {
      await expect(
        service.getStats('9999999999', 'duel'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('a Captain who blocked you is unavailable (Profile #13, M10)', async () => {
      blocks.isBlockedBy.mockResolvedValue(true);
      await expect(
        service.getProfile(SELF, '3170582941'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: PROFILE_UNAVAILABLE }),
      });
      expect(blocks.isBlockedBy).toHaveBeenCalledWith(SELF, OTHER);
    });
  });

  it('own profile: 10-digit Player ID, level, rank + sub-tier, crew, Fortune and balances', async () => {
    const { data } = await service.getProfile(SELF, '4829105736');
    expect(data).toMatchObject({
      player_id: '4829105736',
      username: 'Habeeb01',
      is_self: true,
      title: { id: 13, name: 'Al-Amir' },
      // Crew #7: the equipped emblem beside the tag
      crew: { id: 'c1', tag: 'DKNG', name: 'Desert Kings', emblemId: 12 },
      level: { level: 27, level_target: 37800, current_base_xp: 35100 },
      rank: {
        rank_id: 5,
        name: 'Saqr',
        sub_tier: 3,
        next_rank_id: 4,
        next_name: 'Fursan',
      },
      fortune: 18420,
      balances: { rc: 2450, rg: 160 },
      rename_cards: 1,
      car: { car_id: 5, skin_id: 9 },
      renamed: null,
    });
  });

  it("Profile #7: another Captain's car carries their plate, not the viewer's (Kanak 2026-11-24)", async () => {
    garage.selectedPlate.mockImplementation((userId: string) =>
      Promise.resolve(
        userId === OTHER
          ? {
              assetId: 12,
              isDefault: false,
              display: 'A 786',
              country: 'KSA',
              tier: 'Crown',
            }
          : null,
      ),
    );
    const { data } = await service.getProfile(SELF, '3170582941');
    expect(garage.selectedPlate).toHaveBeenCalledWith(
      OTHER,
      expect.objectContaining({ eqpCar: 5, eqpGlobalSkin: 9 }),
    );
    expect(data.car).toEqual({
      car_id: 5,
      skin_id: 9,
      plate: { display: 'A 786', country: 'KSA', is_default: false },
    });

    // a failed plate read still shows the profile (no plate: the client paints the default)
    garage.selectedPlate.mockRejectedValue(new Error('down'));
    expect(
      (await service.getProfile(SELF, '3170582941')).data.car.plate,
    ).toBeNull();
  });

  it('M21 Profile #19: the ↺ with the previous name for 7 days after a change', async () => {
    users.recentRenames.mockResolvedValue(
      new Map([
        [OTHER, { previous: 'OldName7', at: '2026-11-19T08:00:00.000Z' }],
      ]),
    );
    const { data } = await service.getProfile(SELF, '3170582941');
    expect(users.recentRenames).toHaveBeenCalledWith(
      [OTHER],
      new Date('2026-11-21T12:00:00Z'),
    );
    expect(data.renamed).toEqual({
      previous: 'OldName7',
      at: '2026-11-19T08:00:00.000Z',
    });
  });

  it('M21 (Maulik §40): Rename Cards held = the RNC-001 stack, the one count', async () => {
    stack.count.mockResolvedValue(4);
    expect(
      (await service.getProfile(SELF, '4829105736')).data.rename_cards,
    ).toBe(4);
    expect(stack.count).toHaveBeenCalledWith(SELF);
    expect(await service.renameCards(SELF)).toBe(4);
  });

  describe('STO-27 rename (Authentication #17-18)', () => {
    const fail = (raw: string) =>
      service
        .rename(SELF, raw)
        .catch((e: { response?: { code?: string } }) => e.response?.code);

    beforeEach(() => {
      serveChatFilter();
      users.isUsernameTakenBy.mockResolvedValue(false);
      users.renameUser.mockImplementation(
        (_id: string, _old: string, name: string) =>
          Promise.resolve({ message: 'ok', data: { first_name: name } }),
      );
    });

    it('Garage #10 (M16): letters (Arabic too), numbers or _, 3-16 characters', async () => {
      for (const ok of [
        'Falcon7',
        'صقر_الصحراء',
        'Zain_Khalil',
        'a_b_c',
        'abc',
      ])
        await expect(service.rename(SELF, ok)).resolves.toBeDefined();
      for (const bad of [
        'ab',
        'Ahmed#4821',
        'Zain Khalil',
        'x'.repeat(17),
        '   ',
        'semi;colon',
      ])
        expect(await fail(bad)).toBe('USERNAME_INVALID');
    });

    it('trims spaces before saving', async () => {
      await service.rename(SELF, '  Desert_Rider ');
      expect(users.renameUser).toHaveBeenCalledWith(
        SELF,
        'Habeeb01',
        'Desert_Rider',
      );
    });

    it('same name, taken name, no card → refused, nothing written', async () => {
      expect(await fail('Habeeb01')).toBe('USERNAME_UNCHANGED');
      users.isUsernameTakenBy.mockResolvedValue(true);
      expect(await fail('Zain_Khalil')).toBe('USERNAME_TAKEN');
      users.isUsernameTakenBy.mockResolvedValue(false);
      expect(stack.spend).not.toHaveBeenCalled();
      stack.spend.mockResolvedValue(false); // no card on the stack
      expect(await fail('Falcon7')).toBe('NO_RENAME_CARD');
      expect(users.renameUser).not.toHaveBeenCalled();
      expect(stack.undo).not.toHaveBeenCalled();
    });

    it('a name write that fails gives the card back (taken in between)', async () => {
      users.renameUser.mockRejectedValue({ code: 11000 });
      expect(await fail('Falcon7')).toBe('USERNAME_TAKEN');
      const ref = stack.spend.mock.calls[0][1] as string;
      expect(ref).toMatch(new RegExp(`^rename:${SELF}:[0-9a-f]{24}$`));
      expect(stack.undo).toHaveBeenCalledWith(ref);
    });

    it('a generated Guest# name sent back is unchanged, not invalid', async () => {
      users.findLeanById.mockResolvedValueOnce({ firstName: 'Guest#3302188' });
      expect(await fail(' Guest#3302188 ')).toBe('USERNAME_UNCHANGED');
      expect(await fail('Guest#3302189')).toBe('USERNAME_INVALID');
    });

    describe('Chat System #9: strong words in a Username', () => {
      it.each([
        ['English', 'Fuckrider'],
        ['English, other case', 'SHIT_Racer'],
        ['look-alike letters', 'sh1t_driver'],
        ['look-alike digits', 'b1tch99'],
        ['Arabic letter variant + tatweel', 'قحـبة'],
        ['repeated letters', 'fuuuuck'],
        ['Arabic', 'شرموط'],
        ['Arabic with a prefix', 'يا_شرموط'],
        ['Arabic exact word', 'كسمك'],
        ['spelled out with _', 'f_u_c_k'],
        ['a word inside a longer name', 'xXbitchXx'],
      ])('%s (%s) → USERNAME_BLOCKED, no card used, nothing written', async (_label, name) => {
        expect(await fail(name)).toBe('USERNAME_BLOCKED');
        expect(stack.spend).not.toHaveBeenCalled();
        expect(stack.undo).not.toHaveBeenCalled();
        expect(users.renameUser).not.toHaveBeenCalled();
        // checked before the "taken" lookup, so it never says a blocked name is taken
        expect(users.isUsernameTakenBy).not.toHaveBeenCalled();
      });

      it('the refusal is a 400 with the code and a plain message', async () => {
        const error = await service.rename(SELF, 'Fuckrider').catch((e) => e);
        expect(error.getStatus()).toBe(400);
        // the GDD text (Authentication #17, INV-07)
        expect(error.getResponse()).toEqual({
          code: 'USERNAME_BLOCKED',
          message: "This name isn't allowed. Try another one.",
        });
      });

      it.each([
        'Dickens',
        'Cocktail',
        'Hancock',
        'Classic',
        'Assassin',
        'Passenger',
        'Niger_Delta',
        'Titan',
        'Bassam',
        'كسب',
        'صقر_الصحراء',
        'Ahmed2026',
      ])('a clean name (%s) still renames and uses one card', async (name) => {
        await expect(service.rename(SELF, name)).resolves.toBeDefined();
        expect(stack.spend).toHaveBeenCalledTimes(1);
        expect(users.renameUser).toHaveBeenCalledWith(SELF, 'Habeeb01', name);
      });

      it('the rules come first: a too-short or invalid name is USERNAME_INVALID', async () => {
        expect(await fail('f*k')).toBe('USERNAME_INVALID');
      });

      it('reads the live `chat_filter` list: a word added by the admin blocks at once', async () => {
        serveChatFilter({ exact: [], contains: ['falcon'], no_merge: [] });
        expect(await fail('Falcon7')).toBe('USERNAME_BLOCKED');
        expect(stack.spend).not.toHaveBeenCalled();
      });
    });

    it('a rename uses one card and returns the client payload with the cards left', async () => {
      stack.count.mockResolvedValue(0); // after the card is used
      const res = await service.rename(SELF, 'Falcon7');
      expect(users.isUsernameTakenBy).toHaveBeenCalledWith('Falcon7', SELF);
      expect(stack.spend).toHaveBeenCalledTimes(1);
      expect(stack.spend.mock.calls[0][0]).toBe(SELF);
      expect(stack.undo).not.toHaveBeenCalled();
      expect(res.data).toMatchObject({
        first_name: 'Falcon7',
        rename_cards: 0,
      });
    });
  });

  describe('INV-07 name check while typing (Garage #10, M16)', () => {
    const check = async (raw: string) =>
      (await service.nameAvailability(SELF, raw)).data;

    beforeEach(() => {
      serveChatFilter();
      users.isUsernameTakenBy.mockResolvedValue(false);
    });

    it('free → available; the rules, the same name and a taken name say why', async () => {
      expect(await check(' Falcon7 ')).toEqual({
        username: 'Falcon7',
        available: true,
        code: null,
      });
      expect(users.isUsernameTakenBy).toHaveBeenCalledWith('Falcon7', SELF);
      expect((await check('ab')).code).toBe('USERNAME_INVALID');
      expect((await check('Zain Khalil')).code).toBe('USERNAME_INVALID');
      expect((await check('Habeeb01')).code).toBe('USERNAME_UNCHANGED');
      users.isUsernameTakenBy.mockResolvedValue(true);
      expect(await check('Zain_Khalil')).toMatchObject({
        available: false,
        code: 'USERNAME_TAKEN',
      });
    });

    it('Chat System #9: a strong word says USERNAME_BLOCKED, before "taken", nothing written', async () => {
      expect(await check('Fuckrider')).toEqual({
        username: 'Fuckrider',
        available: false,
        code: 'USERNAME_BLOCKED',
      });
      expect((await check('sh1t_driver')).code).toBe('USERNAME_BLOCKED');
      expect((await check('شرموط')).code).toBe('USERNAME_BLOCKED');
      expect(users.isUsernameTakenBy).not.toHaveBeenCalled();
      expect(users.renameUser).not.toHaveBeenCalled();
      expect(stack.spend).not.toHaveBeenCalled();
      expect((await check('Dickens')).available).toBe(true);
    });

    it('reads only: no card check, nothing written', async () => {
      stack.count.mockResolvedValue(0); // no card left: still checkable
      expect((await check('Falcon7')).available).toBe(true);
      expect(users.renameUser).not.toHaveBeenCalled();
      expect(stack.spend).not.toHaveBeenCalled();
    });
  });

  describe('Chat System #9: My names switch', () => {
    beforeEach(() => {
      serveChatFilter();
      users.nameHistory.mockResolvedValue([
        { name: 'Falcon7', kind: 'renamed' },
        { name: 'Fuckrider', kind: 'renamed' }, // set before the check existed
        { name: 'Desert_Rider', kind: 'renamed' },
      ]);
      users.lastNameSwitchAt.mockResolvedValue(null);
      users.isUsernameTakenBy.mockResolvedValue(false);
      users.switchUsername.mockImplementation(
        (_id: string, _old: string, name: string) =>
          Promise.resolve({ message: 'ok', data: { first_name: name } }),
      );
    });

    it('an older name that holds a strong word is not listed in My names', async () => {
      const { data } = await service.myNames(SELF);
      expect(data.saved).toEqual(['Falcon7', 'Desert_Rider']);
    });

    it('asking for it directly is refused with USERNAME_BLOCKED: no switch, no history row, no card', async () => {
      for (const asked of ['Fuckrider', ' fuckrider ', 'FUCKRIDER']) {
        const error = await service.switchName(SELF, asked).catch((e) => e);
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toEqual({
          code: 'USERNAME_BLOCKED',
          message: "This name isn't allowed. Try another one.",
        });
      }
      expect(users.switchUsername).not.toHaveBeenCalled();
      expect(users.renameUser).not.toHaveBeenCalled();
      expect(stack.spend).not.toHaveBeenCalled();
    });

    it('the cooldown does not hide the refusal, and a clean name that is not saved stays NAME_NOT_SAVED', async () => {
      users.lastNameSwitchAt.mockResolvedValue(new Date('2026-11-21T10:00:00Z'));
      await expect(service.switchName(SELF, 'Fuckrider')).rejects.toMatchObject({
        response: { code: 'USERNAME_BLOCKED' },
      });
      await expect(service.switchName(SELF, 'Falcon_Unsaved')).rejects.toMatchObject({
        response: { code: 'NAME_NOT_SAVED' },
      });
    });

    it('a clean saved name still switches for free', async () => {
      await service.switchName(SELF, 'Falcon7');
      expect(users.switchUsername).toHaveBeenCalledWith(SELF, 'Habeeb01', 'Falcon7');
      expect(stack.spend).not.toHaveBeenCalled();
    });
  });

  it('another profile: Fortune is public, balances are owner-only', async () => {
    const { data } = await service.getProfile(SELF, '3170582941');
    expect(data.is_self).toBe(false);
    expect(data.fortune).toBe(18420);
    expect(data.balances).toBeNull();
    expect(data.rename_cards).toBeNull();
    expect(stack.count).not.toHaveBeenCalled();
  });

  it.each(['none', 'pending_out', 'pending_in', 'friends'])(
    "another profile carries the viewer's friend relation: %s (SOC-01, Friend R10)",
    async (rel) => {
      friends.relationTo.mockResolvedValue(rel);
      const { data } = await service.getProfile(SELF, '3170582941');
      expect(data.relation).toBe(rel);
      expect(friends.relationTo).toHaveBeenCalledWith(SELF, OTHER);
    },
  );

  it('own profile has no friend relation', async () => {
    const { data } = await service.getProfile(SELF, '4829105736');
    expect(data.relation).toBeNull();
    expect(friends.relationTo).not.toHaveBeenCalled();
  });

  it('no crew and no title → null, never invented', async () => {
    crewMembers.findByUserId.mockResolvedValue(null);
    inventory.findByUserIdMongoDoc.mockResolvedValue({});
    const { data } = await service.getProfile(SELF, '3170582941');
    expect(data.crew).toBeNull();
    expect(data.title).toBeNull();
    expect(assets.fetchAssets).not.toHaveBeenCalled();
  });

  it('BF10 / BF35: an empty photo / photo frame reads as PHO-S01 / PFR-S01 (901), an empty name frame -1; asset 0 stays a real item (photo 0, PFR-001)', async () => {
    inventory.findByUserIdMongoDoc.mockResolvedValue({ eqpAvatar: null, eqpNameFrame: 10 });
    let { data } = await service.getProfile(SELF, '3170582941');
    expect([data.photo_id, data.photo_frame_id, data.name_frame_id]).toEqual([901, 901, 10]);
    inventory.findByUserIdMongoDoc.mockResolvedValue({ eqpAvatar: 0, eqpAvatarFrame: 0, eqpNameFrame: 0 });
    ({ data } = await service.getProfile(SELF, '3170582941'));
    expect([data.photo_id, data.photo_frame_id, data.name_frame_id]).toEqual([0, 0, 0]);
  });

  describe('BF11: the blank photo / frame placeholder (admin config `starter`)', () => {
    const cfg = config as unknown as { get?: jest.Mock };
    afterEach(() => delete cfg.get);

    it('no photo / frame: the starter items PHO-S01 / PFR-S01 (BF35) and the read carries their art keys', async () => {
      inventory.findByUserIdMongoDoc.mockResolvedValue({ eqpNameFrame: 10, eqpTitle: 46 });
      cfg.get = jest.fn().mockRejectedValue(new Error('config down'));
      const { data } = await service.getProfile(SELF, '3170582941');
      expect([data.photo_id, data.photo_frame_id]).toEqual([901, 901]);
      expect(data.blank_art).toEqual({ photo: 'profile_100', photo_frame: 'frame_01' });
    });

    it('an admin change is what the read sends', async () => {
      cfg.get = jest.fn().mockResolvedValue({ default_photo: 'profile_100_v2', default_frame: 'frame_01_v2' });
      const { data } = await service.getProfile(SELF, '4829105736');
      expect(cfg.get).toHaveBeenCalledWith('starter');
      expect(data.blank_art).toEqual({ photo: 'profile_100_v2', photo_frame: 'frame_01_v2' });
    });

    it('owned photo 0 / frame 0 stay real items next to the placeholder', async () => {
      inventory.findByUserIdMongoDoc.mockResolvedValue({ eqpAvatar: 0, eqpAvatarFrame: 0, eqpNameFrame: 10 });
      const { data } = await service.getProfile(SELF, '3170582941');
      expect([data.photo_id, data.photo_frame_id]).toEqual([0, 0]);
      expect(data.blank_art.photo).toBe('profile_100');
    });
  });

  it('stats read matchmaking rows only and filter the season window', async () => {
    const inS1 = {
      position: 1,
      dnfReason: 0,
      driftScore: 100,
      longestDriftTime: 1,
      createdAt: new Date('2026-12-05T00:00:00Z'),
    };
    const before = {
      position: 1,
      dnfReason: 0,
      driftScore: 900,
      longestDriftTime: 9,
      createdAt: new Date('2026-11-01T00:00:00Z'),
    };
    matches.findProfileRows.mockResolvedValue([inS1, before]);
    config.getActive.mockResolvedValue({ payload: { seasons: [] } });
    clock.seasonBounds.mockReturnValue({
      start: new Date('2026-11-30T21:00:00Z'),
      end: new Date('2026-12-31T21:00:00Z'),
    });

    const { data } = await service.getStats('3170582941', 'duel', '1');
    expect(matches.findProfileRows).toHaveBeenCalledWith(OTHER, 'mode1', {
      rooms: 'matchmaking',
    });
    expect(data).toMatchObject({
      season: 1,
      matches: 1,
      high_score: 100,
      streak_current: 2,
      streak_best: 2,
    });

    const all = await service.getStats('3170582941', 'duel', 'all');
    expect(all.data).toMatchObject({
      season: null,
      matches: 2,
      high_score: 900,
    });
  });

  it('stats list the seasons played: the current one first, then past seasons with a ranked match (SOC-06d)', async () => {
    const s1 = {
      position: 1,
      dnfReason: 0,
      driftScore: 1,
      longestDriftTime: 1,
      createdAt: new Date('2026-12-05T00:00:00Z'),
    };
    const s3 = {
      position: 2,
      dnfReason: 0,
      driftScore: 1,
      longestDriftTime: 1,
      createdAt: new Date('2027-04-05T00:00:00Z'),
    };
    matches.findProfileRows
      .mockResolvedValueOnce([s3])
      .mockResolvedValueOnce([s1]);
    config.getActive.mockResolvedValue({ payload: { seasons: [] } });
    clock.seasonIndex.mockImplementation((_s: unknown, at?: Date) =>
      !at ? 4 : at.getUTCFullYear() === 2026 ? 1 : 3,
    );
    const { data } = await service.getStats('3170582941', 'duel', 'all');
    expect(data.seasons).toEqual([
      { season_id: 4, name: null, current: true },
      { season_id: 3, name: null, current: false },
      { season_id: 1, name: null, current: false },
    ]);
  });

  it('before Season 1 the list is empty (All-Time only)', async () => {
    matches.findProfileRows.mockResolvedValue([
      { position: 1, dnfReason: 0, createdAt: new Date() },
    ]);
    config.getActive.mockResolvedValue({ payload: { seasons: [] } });
    clock.seasonIndex.mockReturnValue(0);
    const { data } = await service.getStats('3170582941', 'elimination');
    expect(data.seasons).toEqual([]);
  });

  it('history reads only the caller and caps at 50', async () => {
    matches.findProfileRows.mockResolvedValue([]);
    await service.getHistory(SELF, 'elimination', 'custom');
    expect(matches.findProfileRows).toHaveBeenCalledWith(SELF, 'mode1', {
      rooms: 'custom',
      limit: 50,
    });
  });

  it("another Captain's history: read-only by Player ID, same rows (Stats & History #7)", async () => {
    matches.findProfileRows.mockResolvedValue([]);
    const { data } = await service.getPlayerHistory(
      SELF,
      '3170582941',
      'duel',
      'matchmaking',
    );
    expect(data).toEqual({ mode: 'duel', source: 'matchmaking', rows: [] });
    expect(matches.findProfileRows).toHaveBeenCalledWith(OTHER, 'mode1', {
      rooms: 'matchmaking',
      limit: 50,
    });
    expect(blocks.isBlockedBy).toHaveBeenCalledWith(SELF, OTHER);
  });

  it("another Captain's history: unknown, suspended or blocking Captain is unavailable", async () => {
    for (const pid of ['9999999999', '1111111111']) {
      await expect(
        service.getPlayerHistory(SELF, pid, 'duel'),
      ).rejects.toBeInstanceOf(NotFoundException);
    }
    blocks.isBlockedBy.mockResolvedValue(true);
    await expect(
      service.getPlayerHistory(SELF, '3170582941', 'club'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: PROFILE_UNAVAILABLE }),
    });
    expect(matches.findProfileRows).not.toHaveBeenCalled();
  });

  it('own history by Player ID skips the block check', async () => {
    matches.findProfileRows.mockResolvedValue([]);
    await service.getPlayerHistory(SELF, '4829105736', 'elimination');
    expect(blocks.isBlockedBy).not.toHaveBeenCalled();
    expect(matches.findProfileRows).toHaveBeenCalledWith(SELF, 'mode1', {
      rooms: 'matchmaking',
      limit: 50,
    });
  });

  it('assertOwnHistory refuses another player', () => {
    expect(() => service.assertOwnHistory(SELF, OTHER)).toThrow(
      ForbiddenException,
    );
    expect(() => service.assertOwnHistory(SELF, SELF)).not.toThrow();
  });
});
