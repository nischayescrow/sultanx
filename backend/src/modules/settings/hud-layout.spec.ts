import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateSettingsDto } from './dto/settings.dto';
import {
  defaultHudItems,
  HUD_DEFAULT_SPOT,
  HUD_ITEM_IDS,
  HUD_MODE_ITEMS,
  HUD_MODES,
  HUD_V1_ITEM_IDS,
  hudLayoutProblems,
  hudLayoutV1ToV2,
  hudModeDefaultSpot,
  hudModeProblems,
  mirrorAnchor,
  toHudLayoutView,
  type HudItemId,
  type HudLayoutItem,
  type HudLayoutModes,
  type HudMode,
} from './hud-layout';

type Migration = {
  plan(db: unknown): Promise<{ counts: Record<string, unknown> }>;
  mirroredDefaults(): HudLayoutItem[];
  up(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261209120000-bf44HudLayout.js') as Migration;

const item = (over: Partial<HudLayoutItem> = {}): HudLayoutItem => ({
  id: 'gas',
  anchor: 'BR',
  x: 195,
  y: 201,
  scale: 1,
  opacity: 1,
  ...over,
});

/** The same checks as the global ValidationPipe (whitelist + forbid). */
async function errorsOf(body: unknown): Promise<string[]> {
  const dto = plainToInstance(UpdateSettingsDto, body);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const out: string[] = [];
  const walk = (list: typeof errors, path: string) => {
    for (const e of list) {
      const p = path ? `${path}.${e.property}` : e.property;
      for (const m of Object.values(e.constraints ?? {}))
        out.push(`${p}: ${m}`);
      walk(e.children ?? [], p);
    }
  };
  walk(errors, '');
  return out;
}

const layout = (items: unknown[], over: Record<string, unknown> = {}) => ({
  hudLayout: {
    version: 1,
    updatedAt: '2026-12-09T10:00:00.000Z',
    items,
    ...over,
  },
});

describe('BF44 HUD layout (Settings › HUD Layout sheet)', () => {
  it('knows the 9 version 1 item ids of the GDD', () => {
    expect([...HUD_V1_ITEM_IDS]).toEqual([
      'steerLeft',
      'steerRight',
      'steerWheel',
      'gas',
      'brake',
      'handbrake',
      'minimap',
      'speedGauge',
      'standings',
    ]);
  });

  it('default spots match the UI Rules › HUD controls (1920×1080)', () => {
    // handbrake right 476 / bottom 274, 129 px → centre 540.5 / 338.5 from BR
    expect(HUD_DEFAULT_SPOT.handbrake).toEqual({
      anchor: 'BR',
      x: 540.5,
      y: 338.5,
    });
    // steer left 100 px from the left, 60 px from the bottom, 162 px
    expect(HUD_DEFAULT_SPOT.steerLeft).toEqual({
      anchor: 'BL',
      x: 181,
      y: 141,
    });
    // gas 100 px from the right, 60 px from the bottom, 190 × 282
    expect(HUD_DEFAULT_SPOT.gas).toEqual({ anchor: 'BR', x: 195, y: 201 });
    // brake 27 px left of the gas: right edge 1603 → centre 1505.5
    expect(HUD_DEFAULT_SPOT.brake).toEqual({ anchor: 'BR', x: 414.5, y: 159 });
    // steering wheel (GDD 2026-12-10b, HUD-01d): 280 px circle, 100 px from
    // the left, 60 px from the bottom → centre 240 / 200 from BL
    expect(HUD_DEFAULT_SPOT.steerWheel).toEqual({
      anchor: 'BL',
      x: 240,
      y: 200,
    });
  });

  it('MIRROR flips left ↔ right only', () => {
    expect(mirrorAnchor('TL')).toBe('TR');
    expect(mirrorAnchor('BR')).toBe('BL');
    const mirrored = defaultHudItems(true);
    expect(mirrored).toHaveLength(9);
    // the wheel is one item: it just moves to the other side
    expect(mirrored.find((i) => i.id === 'steerWheel')).toEqual(
      item({ id: 'steerWheel', anchor: 'BR', x: 240, y: 200 }),
    );
    expect(mirrored.find((i) => i.id === 'handbrake')).toEqual(
      item({ id: 'handbrake', anchor: 'BL', x: 540.5, y: 338.5 }),
    );
    expect(mirrored.find((i) => i.id === 'minimap')?.anchor).toBe('TR');
    // the steer pair keeps "< >": each arrow takes its partner's flipped spot
    const left = mirrored.find((i) => i.id === 'steerLeft');
    const right = mirrored.find((i) => i.id === 'steerRight');
    const plain = defaultHudItems();
    expect(left).toEqual({
      ...plain.find((i) => i.id === 'steerRight'),
      id: 'steerLeft',
      anchor: 'BR',
    });
    expect(right).toEqual({
      ...plain.find((i) => i.id === 'steerLeft'),
      id: 'steerRight',
      anchor: 'BR',
    });
    // from the right edge: the left arrow sits further in, so it is on the left
    expect(left!.x).toBeGreaterThan(right!.x);
  });

  it('version 1: lists a duplicate id, EXIT CAR and a gauge / standings under 100 %', () => {
    expect(hudLayoutProblems([item({ id: 'exitCar' })])).toEqual([
      'exitCar is not in version 1',
    ]);
    expect(hudLayoutProblems([item(), item({ id: 'brake' })])).toEqual([]);
    expect(hudLayoutProblems([item(), item()])).toEqual([
      'gas is listed twice',
    ]);
    expect(
      hudLayoutProblems([
        item({ id: 'speedGauge', scale: 0.95 }),
        item({ id: 'standings', scale: 0.85 }),
        item({ id: 'minimap', scale: 0.85 }),
      ]),
    ).toEqual([
      'speedGauge scale must be at least 1',
      'standings scale must be at least 1',
    ]);
  });

  it('a stored layout reads as version 2 with an ISO date; none reads as null', () => {
    expect(toHudLayoutView(null)).toBeNull();
    expect(toHudLayoutView({ items: [] })).toBeNull();
    const v1 = toHudLayoutView({
      version: 1,
      updatedAt: '2026-12-09T10:00:00.000Z' as unknown as Date,
      items: [item()],
    });
    expect(v1?.version).toBe(2);
    expect(v1?.updatedAt).toBe('2026-12-09T10:00:00.000Z');
    expect(v1?.modes.duel).toEqual({ mirror: false, items: [item()] });
  });
});

describe('BF44 PATCH /settings hudLayout version 1 validation (whole object)', () => {
  it('accepts every item at its limits', async () => {
    const all = HUD_V1_ITEM_IDS.map((id, n) =>
      item({
        id,
        anchor: (['TL', 'TR', 'BL', 'BR'] as const)[n % 4],
        x: n % 2 ? 0 : 1920,
        y: n % 2 ? 1080 : 0,
        scale: id === 'speedGauge' || id === 'standings' ? 1 : 0.85,
        opacity: n % 2 ? 0.4 : 1,
      }),
    );
    expect(await errorsOf(layout(all))).toEqual([]);
    expect(await errorsOf(layout([item({ scale: 1.3 })]))).toEqual([]);
    expect(await errorsOf(layout([]))).toEqual([]);
  });

  it.each([
    ['an unknown id', [item({ id: 'nitro' as never })]],
    ['EXIT CAR (version 2 only)', [item({ id: 'exitCar' })]],
    ['a bad anchor', [item({ anchor: 'CC' as never })]],
    ['x past 1920', [item({ x: 1921 })]],
    ['negative y', [item({ y: -1 })]],
    ['y past 1080', [item({ y: 1081 })]],
    ['scale under 0.85', [item({ scale: 0.84 })]],
    ['scale over 1.30', [item({ scale: 1.31 })]],
    ['gauge under 1.00', [item({ id: 'speedGauge', scale: 0.9 })]],
    ['standings under 1.00', [item({ id: 'standings', scale: 0.99 })]],
    ['opacity under 0.40', [item({ opacity: 0.39 })]],
    ['opacity over 1.00', [item({ opacity: 1.01 })]],
    ['a duplicate id', [item(), item()]],
    ['a string number', [{ ...item(), x: '10' }]],
    ['an extra field', [{ ...item(), z: 1 }]],
    ['a missing field', [{ id: 'gas', anchor: 'BR', x: 1, y: 1, scale: 1 }]],
    [
      '10 items',
      [...HUD_V1_ITEM_IDS.map((id) => item({ id })), item({ id: 'gas' })],
    ],
  ])('refuses %s', async (_name, items) => {
    expect((await errorsOf(layout(items as unknown[]))).length).toBeGreaterThan(
      0,
    );
  });

  it.each([
    [{ version: 0 }],
    [{ version: 1.5 }],
    [{ version: 3 }],
    [{ version: 2 }],
    [{ modes: {} }],
    [{ updatedAt: 'yesterday' }],
    [{ updatedAt: undefined }],
    [{ items: 'gas' }],
  ])('refuses the header %j', async (over) => {
    expect((await errorsOf(layout([item()], over))).length).toBeGreaterThan(0);
  });

  it('the old drift button side is gone from SET-05', async () => {
    expect(
      (await errorsOf({ controls: { drift_button: 'left' } })).length,
    ).toBeGreaterThan(0);
  });
});

describe('BF44 migration 20261209120000-bf44HudLayout', () => {
  it('mirrors the same defaults as the API', () => {
    expect(migration.mirroredDefaults()).toEqual(defaultHudItems(true));
  });

  it('up: left-handed without a layout → mirrored layout; side removed everywhere', async () => {
    const calls: { filter: unknown; update: unknown }[] = [];
    const coll = {
      countDocuments: jest.fn(async () => 0),
      aggregate: () => ({ toArray: async () => [] }),
      updateMany: jest.fn(async (filter: unknown, update: unknown) => {
        calls.push({ filter, update });
        return { modifiedCount: 0 };
      }),
    };
    await migration.up({ collection: () => coll });
    expect(calls).toHaveLength(2);
    expect(calls[0].filter).toEqual({
      'controls.driftButtonSide': 'left',
      hudLayout: null,
    });
    const set = (calls[0].update as { $set: Record<string, unknown> }).$set;
    expect(set['bf44.mirrored']).toBe(true);
    expect(set.hudLayout).toMatchObject({
      version: 1,
      items: defaultHudItems(true),
    });
    expect(calls[1].filter).toEqual({
      'controls.driftButtonSide': { $exists: true },
    });
    expect(calls[1].update).toEqual([
      { $set: { 'bf44.driftButtonSide': '$controls.driftButtonSide' } },
      { $unset: 'controls.driftButtonSide' },
    ]);
  });
});

// ---------------------------------------------------------------- BF54

type V2Migration = {
  plan(db: unknown): Promise<{ counts: Record<string, unknown> }>;
  toV2(doc: unknown): { version: number; updatedAt: unknown; modes: HudLayoutModes };
  v1ToV2Modes(items: HudLayoutItem[], wheel: boolean): HudLayoutModes;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const v2Migration =
  require('../../../migrations/20261212140000-bf54HudLayoutV2.js') as V2Migration;

const at = (id: HudItemId, over: Partial<HudLayoutItem> = {}) => {
  const d = HUD_DEFAULT_SPOT[id]!;
  return item({ id, anchor: d.anchor, x: d.x, y: d.y, ...over });
};

/** A mode's full tap-button (or wheel) layout at its defaults. */
const full = (mode: HudMode, wheel = false): HudLayoutItem[] =>
  HUD_MODE_ITEMS[mode]
    .filter((id) =>
      wheel ? id !== 'steerLeft' && id !== 'steerRight' : id !== 'steerWheel',
    )
    .map((id) => {
      const d = hudModeDefaultSpot(mode, id)!;
      return item({ id, anchor: d.anchor, x: d.x, y: d.y });
    });

const v2 = (modes: unknown, over: Record<string, unknown> = {}) => ({
  hudLayout: {
    version: 2,
    updatedAt: '2026-12-12T10:00:00.000Z',
    modes,
    ...over,
  },
});

describe('BF54 HUD layout per mode (Settings › HUD Layout, GDD 2026-12-12 b)', () => {
  it('knows the 10 movable items (EXIT CAR is #10) and the 6 mode keys', () => {
    expect([...HUD_ITEM_IDS]).toEqual([...HUD_V1_ITEM_IDS, 'exitCar']);
    expect([...HUD_MODES]).toEqual([
      'duel',
      'elimination',
      'driftClub',
      'training',
      'royalChase',
      'dhc',
    ]);
  });

  it.each([
    // LAYOUT PER MODE: n items with tap buttons (n - 1 with the wheel)
    ['duel', 7, 6],
    ['elimination', 8, 7],
    ['driftClub', 9, 8],
    ['training', 5, 4],
    ['royalChase', 8, 7],
    ['dhc', 8, 7],
  ] as const)('%s has %i items (%i with the wheel)', (mode, tap, wheel) => {
    expect(full(mode)).toHaveLength(tap);
    expect(full(mode, true)).toHaveLength(wheel);
    expect(hudModeProblems(mode, full(mode))).toEqual([]);
    expect(hudModeProblems(mode, full(mode, true))).toEqual([]);
  });

  it('standings only in Elimination, Drift Club, Royal Chase, DHC; Training has no minimap or gauge; EXIT CAR only in Drift Club', () => {
    const has = (m: HudMode, id: HudItemId) => HUD_MODE_ITEMS[m].includes(id);
    expect(HUD_MODES.filter((m) => has(m, 'standings'))).toEqual([
      'elimination',
      'driftClub',
      'royalChase',
      'dhc',
    ]);
    expect(has('training', 'minimap')).toBe(false);
    expect(has('training', 'speedGauge')).toBe(false);
    expect(HUD_MODES.filter((m) => has(m, 'exitCar'))).toEqual(['driftClub']);
  });

  it('EXIT CAR default: 150 px thumb, right 120, bottom 395 (53 px above the gas)', () => {
    // centre from BR: 120 + 75 = 195, 395 + 75 = 470
    expect(HUD_DEFAULT_SPOT.exitCar).toEqual({ anchor: 'BR', x: 195, y: 470 });
    // the gas top is 60 + 282 = 342 from the bottom: 395 - 342 = 53
    expect(395 - (HUD_DEFAULT_SPOT.gas!.y + 282 / 2)).toBe(53);
  });

  it('standings defaults as on canvas 2: Drift Club left 100, top 456 (420 wide, 4 rows); the others right 100, top 440', () => {
    // Club (HUD-Club-Master): 420 × 261 box → centre 100 + 210 = 310, 456 + 130.5 = 586.5 from TL
    expect(hudModeDefaultSpot('driftClub', 'standings')).toEqual({
      anchor: 'TL',
      x: 310,
      y: 586.5,
    });
    // Elimination / Royal Chase / DHC: 360 × 281 → 100 + 180, 440 + 140.5 from TR
    for (const m of ['elimination', 'royalChase', 'dhc'] as const)
      expect(hudModeDefaultSpot(m, 'standings')).toEqual({
        anchor: 'TR',
        x: 280,
        y: 580.5,
      });
    expect(hudModeDefaultSpot('driftClub', 'gas')).toEqual(
      HUD_DEFAULT_SPOT.gas,
    );
  });

  it.each([
    ['duel', [at('standings', { scale: 1 })], 'standings is not in duel'],
    ['training', [at('standings')], 'standings is not in training'],
    ['training', [at('minimap')], 'minimap is not in training'],
    ['training', [at('speedGauge')], 'speedGauge is not in training'],
    ['elimination', [at('exitCar')], 'exitCar is not in elimination'],
    ['dhc', [at('exitCar')], 'exitCar is not in dhc'],
    ['duel', [at('steerLeft')], 'steerLeft and steerRight go together'],
    ['duel', [at('steerRight')], 'steerLeft and steerRight go together'],
    [
      'driftClub',
      [at('steerLeft'), at('steerRight'), at('steerWheel')],
      'steerWheel or steerLeft + steerRight, not both',
    ],
    ['duel', [at('gas'), at('gas')], 'gas is listed twice'],
    [
      'royalChase',
      [at('speedGauge', { scale: 0.95 })],
      'speedGauge scale must be at least 1',
    ],
  ] as const)('%s refuses %j', (mode, items, problem) => {
    expect(hudModeProblems(mode, items)).toContain(problem);
  });

  it('at most 9 items per mode', () => {
    const ten = [...full('driftClub'), at('steerWheel')];
    expect(hudModeProblems('driftClub', ten)).toContain('at most 9 items');
  });

  it('a mode may list only some items (the rest use that mode default)', () => {
    expect(hudModeProblems('training', [])).toEqual([]);
    expect(hudModeProblems('dhc', [at('gas', { scale: 0.85 })])).toEqual([]);
  });
});

describe('BF54 Migration #5: version 1 → every mode', () => {
  const v1 = (wheelSpot = true): HudLayoutItem[] => [
    ...defaultHudItems().filter((i) => wheelSpot || i.id !== 'steerWheel'),
  ];

  it('copies the version 1 items to every mode, only the ids each mode has; EXIT CAR starts at its default', () => {
    const moved = v1().map((i) =>
      i.id === 'gas' ? { ...i, x: 230, scale: 1.2 } : i,
    );
    const modes = hudLayoutV1ToV2(moved, false);
    expect(Object.keys(modes)).toEqual([...HUD_MODES]);
    for (const m of HUD_MODES) {
      const ids = modes[m]!.items.map((i) => i.id);
      expect(ids.every((id) => HUD_MODE_ITEMS[m].includes(id))).toBe(true);
      expect(ids).not.toContain('exitCar');
      expect(ids).not.toContain('steerWheel');
      expect(modes[m]!.items.find((i) => i.id === 'gas')).toMatchObject({
        x: 230,
        scale: 1.2,
      });
      expect(modes[m]!.mirror).toBe(false);
      expect(hudModeProblems(m, modes[m]!.items)).toEqual([]);
    }
    expect(modes.training!.items.map((i) => i.id)).toEqual([
      'steerLeft',
      'steerRight',
      'gas',
      'brake',
      'handbrake',
    ]);
    expect(modes.duel!.items.map((i) => i.id)).not.toContain('standings');
  });

  it('keeps only the Captain steering choice: the wheel, or the pair', () => {
    const wheel = hudLayoutV1ToV2(v1(), true);
    for (const m of HUD_MODES) {
      const ids = wheel[m]!.items.map((i) => i.id);
      expect(ids).toContain('steerWheel');
      expect(ids).not.toContain('steerLeft');
      expect(ids).not.toContain('steerRight');
    }
    // a version 1 layout without a wheel spot: the wheel uses its default
    const noWheel = hudLayoutV1ToV2(v1(false), true);
    expect(noWheel.duel!.items.map((i) => i.id)).not.toContain('steerWheel');
  });

  it('a left-handed version 1 layout (gas on the left) reads as MIRROR on, items as they were shown', () => {
    const modes = hudLayoutV1ToV2(defaultHudItems(true), false);
    expect(modes.elimination!.mirror).toBe(true);
    expect(modes.elimination!.items.find((i) => i.id === 'gas')!.anchor).toBe(
      'BL',
    );
  });

  it('standings never moved in version 1 → Drift Club keeps its own default spot (size and opacity copied)', () => {
    const items = v1().map((i) =>
      i.id === 'standings' ? { ...i, scale: 1.2, opacity: 0.7 } : i,
    );
    const modes = hudLayoutV1ToV2(items, false);
    expect(modes.driftClub!.items.find((i) => i.id === 'standings')).toEqual(
      item({ id: 'standings', anchor: 'TL', x: 310, y: 586.5, scale: 1.2, opacity: 0.7 }),
    );
    expect(modes.elimination!.items.find((i) => i.id === 'standings')).toEqual(
      item({ id: 'standings', anchor: 'TR', x: 280, y: 580.5, scale: 1.2, opacity: 0.7 }),
    );
    // mirrored: the mirrored default stays "not moved" → Club's own spot, mirrored
    const left = hudLayoutV1ToV2(defaultHudItems(true), false);
    expect(left.driftClub!.items.find((i) => i.id === 'standings')).toMatchObject({
      anchor: 'TR',
      x: 310,
      y: 586.5,
    });
    // moved in version 1: one saved spot for all three, so Club takes it too
    const moved = v1().map((i) => (i.id === 'standings' ? { ...i, y: 640 } : i));
    expect(
      hudLayoutV1ToV2(moved, false).driftClub!.items.find(
        (i) => i.id === 'standings',
      ),
    ).toMatchObject({ anchor: 'TR', x: 280, y: 640 });
  });

  it('a lone steer arrow in version 1 is dropped (it uses its default)', () => {
    const modes = hudLayoutV1ToV2([at('steerLeft'), at('gas')], false);
    expect(modes.duel!.items.map((i) => i.id)).toEqual(['gas']);
  });

  it('the migration copies exactly like the API', () => {
    const cases: [HudLayoutItem[], boolean][] = [
      [v1(), false],
      [v1(), true],
      [defaultHudItems(true), false],
      [v1().map((i) => (i.id === 'standings' ? { ...i, y: 700 } : i)), false],
      [[at('steerRight'), at('minimap', { opacity: 0.5 })], false],
      [[], true],
    ];
    for (const [items, wheel] of cases)
      expect(v2Migration.v1ToV2Modes(items, wheel)).toEqual(
        hudLayoutV1ToV2(items, wheel),
      );
    const doc = {
      hudLayout: { version: 1, updatedAt: new Date(0), items: v1() },
      controls: { gameControlType: 1 },
    };
    expect(v2Migration.toV2(doc)).toEqual({
      version: 2,
      updatedAt: new Date(0),
      modes: hudLayoutV1ToV2(v1(), true),
    });
  });

  it('up: rewrites each version 1 doc once, guarded against a save in between; keeps the version 1 copy', async () => {
    const t = new Date('2026-12-10T10:00:00.000Z');
    const docs = [
      { _id: 'a', hudLayout: { version: 1, updatedAt: t, items: v1() }, controls: { gameControlType: 0 } },
    ];
    const updates: { filter: unknown; update: unknown }[] = [];
    const finds: unknown[] = [];
    const coll = {
      find: jest.fn((filter: unknown) => {
        finds.push(filter);
        return docs;
      }),
      updateOne: jest.fn(async (filter: unknown, update: unknown) => {
        updates.push({ filter, update });
        return { modifiedCount: 1 };
      }),
    };
    await v2Migration.up({ collection: () => coll });
    expect(finds[0]).toMatchObject({
      'hudLayout.items': { $type: 'array' },
      'hudLayout.modes': { $exists: false },
    });
    expect(updates).toHaveLength(1);
    expect(updates[0].filter).toEqual({
      _id: 'a',
      'hudLayout.updatedAt': t,
      'hudLayout.modes': { $exists: false },
    });
    const set = (updates[0].update as { $set: Record<string, unknown> }).$set;
    expect(set.hudLayout).toEqual({
      version: 2,
      updatedAt: t,
      modes: hudLayoutV1ToV2(v1(), false),
    });
    expect(set['bf54.hudLayoutV1']).toBe(docs[0].hudLayout);
  });

  it('down: puts version 1 back only where nobody saved since', async () => {
    const t = new Date('2026-12-10T10:00:00.000Z');
    const old = { version: 1, updatedAt: t, items: v1() };
    const docs = [
      { _id: 'same', hudLayout: { version: 2, updatedAt: t, modes: {} }, bf54: { hudLayoutV1: old } },
      { _id: 'saved', hudLayout: { version: 2, updatedAt: new Date(t.getTime() + 1), modes: {} }, bf54: { hudLayoutV1: old } },
    ];
    const updates: { filter: unknown; update: unknown }[] = [];
    const coll = {
      find: () => docs,
      updateOne: jest.fn(async (filter: unknown, update: unknown) => {
        updates.push({ filter, update });
      }),
    };
    await v2Migration.down({ collection: () => coll });
    expect(updates).toEqual([
      { filter: { _id: 'same' }, update: { $set: { hudLayout: old }, $unset: { bf54: '' } } },
      { filter: { _id: 'saved' }, update: { $unset: { bf54: '' } } },
    ]);
  });
});

describe('BF54 PATCH /settings hudLayout version 2 validation (whole object)', () => {
  const allModes = () =>
    Object.fromEntries(
      HUD_MODES.map((m) => [m, { mirror: m === 'dhc', items: full(m) }]),
    );

  it('accepts every mode at its full tap-button and wheel layouts, a partial modes object and an empty one', async () => {
    expect(await errorsOf(v2(allModes()))).toEqual([]);
    expect(
      await errorsOf(
        v2(
          Object.fromEntries(
            HUD_MODES.map((m) => [m, { mirror: false, items: full(m, true) }]),
          ),
        ),
      ),
    ).toEqual([]);
    expect(
      await errorsOf(v2({ training: { mirror: true, items: [] } })),
    ).toEqual([]);
    expect(await errorsOf(v2({}))).toEqual([]);
  });

  it('accepts the limits: x 0–1920, y 0–1080, scale 0.85 (1.00 with text) – 1.30, opacity 0.40–1.00', async () => {
    const items = [
      at('gas', { x: 0, y: 1080, scale: 0.85, opacity: 0.4 }),
      at('exitCar', { x: 1920, y: 0, scale: 1.3, opacity: 1 }),
      at('standings', { scale: 1 }),
      at('speedGauge', { scale: 1.3 }),
    ];
    expect(
      await errorsOf(v2({ driftClub: { mirror: false, items } })),
    ).toEqual([]);
  });

  it.each([
    ['an unknown mode key', { royal: { mirror: false, items: [] } }],
    ['a mode as an array', { duel: [] }],
    ['a mode without mirror', { duel: { items: [] } }],
    ['mirror as a string', { duel: { mirror: 'yes', items: [] } }],
    ['a mode without items', { duel: { mirror: false } }],
    ['an extra mode field', { duel: { mirror: false, items: [], name: 'x' } }],
    ['standings in Duel', { duel: { mirror: false, items: [at('standings')] } }],
    ['minimap in Training', { training: { mirror: false, items: [at('minimap')] } }],
    ['the gauge in Training', { training: { mirror: false, items: [at('speedGauge')] } }],
    ['EXIT CAR in Elimination', { elimination: { mirror: false, items: [at('exitCar')] } }],
    ['the wheel with the pair', { duel: { mirror: false, items: [at('steerLeft'), at('steerRight'), at('steerWheel')] } }],
    ['a lone steer arrow', { duel: { mirror: false, items: [at('steerRight')] } }],
    ['10 items', { driftClub: { mirror: false, items: [...full('driftClub'), at('steerWheel')] } }],
    ['a duplicate id', { duel: { mirror: false, items: [at('gas'), at('gas')] } }],
    ['an unknown id', { duel: { mirror: false, items: [item({ id: 'nitro' as never })] } }],
    ['x past 1920', { duel: { mirror: false, items: [at('gas', { x: 1921 })] } }],
    ['y under 0', { duel: { mirror: false, items: [at('gas', { y: -1 })] } }],
    ['scale under 0.85', { duel: { mirror: false, items: [at('gas', { scale: 0.8 })] } }],
    ['the gauge under 1.00', { dhc: { mirror: false, items: [at('speedGauge', { scale: 0.95 })] } }],
    ['opacity over 1.00', { duel: { mirror: false, items: [at('gas', { opacity: 1.1 })] } }],
    ['a bad anchor', { duel: { mirror: false, items: [at('gas', { anchor: 'C' as never })] } }],
  ])('refuses %s (whole object)', async (_name, modes) => {
    const body = v2({ ...allModes(), ...modes });
    expect((await errorsOf(body)).length).toBeGreaterThan(0);
  });

  it.each([
    [{ modes: undefined }],
    [{ modes: 'duel' }],
    [{ items: [] }],
    [{ updatedAt: 'today' }],
    [{ version: '2' }],
  ])('refuses the header %j', async (over) => {
    expect((await errorsOf(v2(allModes(), over))).length).toBeGreaterThan(0);
  });
});
