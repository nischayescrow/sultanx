import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateSettingsDto } from './dto/settings.dto';
import {
  defaultHudItems,
  HUD_DEFAULT_SPOT,
  HUD_ITEM_IDS,
  hudLayoutProblems,
  mirrorAnchor,
  toHudLayoutView,
  type HudLayoutItem,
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
  it('knows the 9 item ids of the GDD', () => {
    expect([...HUD_ITEM_IDS]).toEqual([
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

  it('lists a duplicate id and a gauge / standings under 100 %', () => {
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

  it('a stored layout reads with an ISO date; none reads as null', () => {
    expect(toHudLayoutView(null)).toBeNull();
    expect(toHudLayoutView({ items: [] })).toBeNull();
    expect(
      toHudLayoutView({
        version: 1,
        updatedAt: '2026-12-09T10:00:00.000Z' as unknown as Date,
        items: [item()],
      }),
    ).toEqual({
      version: 1,
      updatedAt: '2026-12-09T10:00:00.000Z',
      items: [item()],
    });
  });
});

describe('BF44 PATCH /settings hudLayout validation (whole object)', () => {
  it('accepts every item at its limits', async () => {
    const all = HUD_ITEM_IDS.map((id, n) =>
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
      [...HUD_ITEM_IDS.map((id) => item({ id })), item({ id: 'gas' })],
    ],
  ])('refuses %s', async (_name, items) => {
    expect((await errorsOf(layout(items as unknown[]))).length).toBeGreaterThan(
      0,
    );
  });

  it.each([
    [{ version: 0 }],
    [{ version: 1.5 }],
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
