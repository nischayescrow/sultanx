import {
  abChangeActions,
  abFreezeIssue,
  abFreezeWindows,
  planFreezeHits,
} from './ab-governance';
import type { AbConfig, AbExperiment } from './keys/ab.schema';
import {
  CALENDAR_WINDOWS_DEFAULTS,
  CALENDAR_WINDOWS_LAUNCH_2027,
} from './keys/calendar-windows.schema';

const exp = (over: Partial<AbExperiment> = {}): AbExperiment => ({
  exp_id: 'EX-001',
  name: 'Lobby banner copy',
  layer: 'LY-01',
  unit: 'user',
  state: 'draft',
  risk_tier: 'low',
  traffic_bp: 1_000,
  geos: null,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params: {} },
  ],
  ...over,
});
const ab = (...experiments: AbExperiment[]): AbConfig => ({ experiments });
const acts = (n: AbConfig, c: AbConfig) => [...abChangeActions(n, c)].sort();

describe('abChangeActions (M26 §65 M1)', () => {
  it('maps registry changes to create / edit / approve / ramp', () => {
    expect(acts(ab(exp()), ab())).toEqual(['create']);
    expect(acts(ab(exp({ name: 'x' })), ab(exp()))).toEqual(['edit']);
    expect(acts(ab(exp({ state: 'review' })), ab(exp()))).toEqual(['edit']);
    expect(acts(ab(exp({ state: 'approved' })), ab(exp()))).toEqual([
      'approve',
    ]);
    for (const state of [
      'running',
      'paused',
      'concluded',
      'rolled_out',
    ] as const) {
      expect(acts(ab(exp({ state })), ab(exp()))).toEqual(['ramp']);
    }
    expect(acts(ab(exp({ traffic_bp: 5_000 })), ab(exp()))).toEqual(['ramp']);
    expect(acts(ab(), ab(exp()))).toEqual(['edit']);
    expect(acts(ab(exp()), ab(exp()))).toEqual([]);
  });
});

describe('freeze windows (M26 §65 M4)', () => {
  const cal = CALENDAR_WINDOWS_LAUNCH_2027;

  it('the registry seed has no windows: dates arrive as a draft (§75.8)', () => {
    expect(abFreezeWindows(CALENDAR_WINDOWS_DEFAULTS)).toEqual([]);
  });

  it('launch draft: the GDD dates in Riyadh days; Ramadan counted once', () => {
    expect(abFreezeWindows(cal).map((w) => [w.id, w.from, w.to])).toEqual([
      [
        'gcc_launch_2027',
        '2027-01-31T21:00:00.000Z',
        '2027-02-28T21:00:00.000Z',
      ],
      ['ramadan_2027', '2027-02-07T21:00:00.000Z', '2027-03-10T21:00:00.000Z'],
    ]);
  });

  it('GCC month: Medium/High (and unset) starts and ramps are refused, Low passes', () => {
    const at = new Date('2027-02-03T00:00:00.000Z');
    const start = (tier: AbExperiment['risk_tier']) =>
      abFreezeIssue(
        ab(exp({ risk_tier: tier, state: 'running' })),
        ab(exp({ risk_tier: tier, state: 'approved' })),
        cal,
        at,
      );
    expect(start('low')).toBeNull();
    expect(start('medium')).toMatch(/medium-tier/);
    expect(start('high')).toMatch(/high-tier/);
    expect(start(null)).toMatch(/unset-tier/);
    // A ramp-up counts as a start; a pause or ramp-down does not.
    const running = exp({ risk_tier: 'high', state: 'running' });
    expect(
      abFreezeIssue(
        ab({ ...running, traffic_bp: 2_000 }),
        ab(running),
        cal,
        at,
      ),
    ).toMatch(/EX-001/);
    expect(
      abFreezeIssue(ab({ ...running, state: 'paused' }), ab(running), cal, at),
    ).toBeNull();
    expect(
      abFreezeIssue(ab({ ...running, traffic_bp: 500 }), ab(running), cal, at),
    ).toBeNull();
  });

  it('Ramadan: economy and pricing tests are refused; the ramadan dates count too', () => {
    const econ = exp({ exp_id: 'EX-008', layer: 'LY-02' });
    const at = new Date('2027-02-20T00:00:00.000Z');
    const go = (e: AbExperiment, c = cal, when = at) =>
      abFreezeIssue(ab({ ...e, state: 'running' }), ab(e), c, when);
    expect(go(econ)).toMatch(/economy\/pricing/);
    expect(go(exp({ exp_id: 'EX-009', layer: 'LY-03', geos: ['EG'] }))).toMatch(
      /EX-009/,
    );
    expect(go(exp({ layer: 'LY-04' }))).toBeNull();
    const custom = {
      ramadan: {
        from: '2028-01-27T21:00:00.000Z',
        to: '2028-02-25T21:00:00.000Z',
        geos: [],
      },
      freeze_windows: [],
    };
    expect(go(econ, custom, new Date('2028-02-01T00:00:00.000Z'))).toMatch(
      /Ramadan \(shared calendar\)/,
    );
    expect(
      go(econ, { ...custom, ramadan: null }, new Date('2028-02-01')),
    ).toBeNull();
  });

  it('a freeze window without a rule is listed only', () => {
    const listed = {
      ramadan: null,
      freeze_windows: [
        {
          id: 'x',
          label: 'Ops note',
          from: '2026-01-01T00:00:00.000Z',
          to: '2030-01-01T00:00:00.000Z',
          applies_to: null,
        },
      ],
    };
    expect(abFreezeWindows(listed)).toEqual([]);
  });

  it('collision check (§75.3): GCC blocks only a Med/High START inside it; Ramadan blocks any economy overlap', () => {
    const high = exp({ risk_tier: 'high' });
    const hit = (e: AbExperiment, from: string, to: string) =>
      planFreezeHits({ exp: e, from, to }, cal).map((w) => w.id);
    // High, starts 23 Jan, runs into the GCC month: allowed (rule only;
    // EX-005 itself now ends 31 Jan, Maulik §77).
    expect(
      hit(high, '2027-01-22T21:00:00.000Z', '2027-02-08T21:00:00.000Z'),
    ).toEqual([]);
    // Starts on 1 Feb 00:00 Riyadh (window start) or later: blocked.
    expect(
      hit(high, '2027-01-31T21:00:00.000Z', '2027-02-05T21:00:00.000Z'),
    ).toEqual(['gcc_launch_2027']);
    expect(
      hit(high, '2027-02-27T21:00:00.000Z', '2027-03-05T21:00:00.000Z'),
    ).toEqual(['gcc_launch_2027']);
    // Starts 1 Mar 00:00 Riyadh (window end, exclusive): allowed.
    expect(
      hit(high, '2027-02-28T21:00:00.000Z', '2027-03-05T21:00:00.000Z'),
    ).toEqual([]);
    // Low starts in the GCC month: allowed.
    expect(
      hit(
        exp({ risk_tier: 'low' }),
        '2027-02-02T00:00:00.000Z',
        '2027-02-05T00:00:00.000Z',
      ),
    ).toEqual([]);
    expect(
      planFreezeHits(
        {
          exp: exp({ layer: 'LY-02' }),
          from: '2027-01-20T00:00:00.000Z',
          to: '2027-02-15T00:00:00.000Z',
        },
        cal,
      ).map((w) => w.id),
    ).toEqual(['ramadan_2027']);
    expect(planFreezeHits({ exp: exp(), from: null, to: null }, cal)).toEqual(
      [],
    );
  });
});
