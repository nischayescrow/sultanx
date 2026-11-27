import { abSchema, type AbExperiment } from './ab.schema';

/** M26 (Maulik §65 M5): BF16-pending tests, the LY-03 pricing cap and the geo fence. */
function exp(over: Partial<AbExperiment> = {}): AbExperiment {
  return {
    exp_id: 'EX-012',
    name: 'Showroom floor size',
    layer: 'LY-03',
    unit: 'user',
    state: 'draft',
    risk_tier: 'high',
    traffic_bp: 1_000,
    geos: null,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      { id: 'B', control: false, weight_bp: 5_000, params: {} },
    ],
    ...over,
  };
}

const issues = (e: AbExperiment) => {
  const r = abSchema.safeParse({ experiments: [e] });
  return r.success ? '' : r.error.issues.map((i) => i.message).join(' | ');
};

describe('ab schema · M26 M5', () => {
  // BF16: EX-006 and EX-013 left the list once their hooks applied the
  // arm (ab-bf16.schema.spec.ts); EX-007 waits for mission RC from the table.
  it.each(['EX-007', 'EX-010'])(
    '%s is listed only until its hook pays: drafted, never running',
    (id) => {
      const geos = null;
      const layer = id === 'EX-007' ? 'LY-02' : 'LY-03';
      expect(issues(exp({ exp_id: id, layer, geos }))).toBe('');
      expect(
        issues(exp({ exp_id: id, layer, geos, state: 'running' })),
      ).toMatch(/listed only until its hook exists/);
    },
  );

  // BF26 on hold (Maulik §78 / §79 item 1): wave 1 can be drafted and
  // approved, but nothing starts it until its hook exists.
  it.each(['EX-002', 'EX-001', 'EX-017', 'EX-005', 'EX-011'])(
    '%s (BF26 wave 1) is listed only until its hook exists',
    (id) => {
      for (const state of ['draft', 'review', 'approved'] as const) {
        expect(issues(exp({ exp_id: id, state }))).toBe('');
      }
      for (const state of ['running', 'paused', 'rolled_out'] as const) {
        expect(issues(exp({ exp_id: id, state }))).toMatch(
          new RegExp(`${id} is listed only until its hook exists`),
        );
      }
    },
  );

  it('LY-03 pricing tests stop at 40 %; other LY-03 tests at 50 %', () => {
    expect(issues(exp({ exp_id: 'EX-009', traffic_bp: 4_000 }))).toBe('');
    expect(issues(exp({ exp_id: 'EX-009', traffic_bp: 4_001 }))).toMatch(
      /pricing tests allow at most 4000/,
    );
    expect(issues(exp({ exp_id: 'EX-012', traffic_bp: 5_000 }))).toBe('');
    expect(issues(exp({ exp_id: 'EX-012', traffic_bp: 5_001 }))).toMatch(
      /LY-03 allows at most 5000/,
    );
  });

  it('EX-013 is fenced to EG + MA, never GCC, and needs the fence before review', () => {
    const variants = [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'B',
        control: false,
        weight_bp: 5_000,
        params: { 'subscriptions.falcon_product': 'falcon_vault_399' },
      },
    ];
    expect(
      issues(
        exp({
          exp_id: 'EX-013',
          geos: ['EG', 'MA'],
          state: 'review',
          variants,
        }),
      ),
    ).toBe('');
    expect(issues(exp({ exp_id: 'EX-013', state: 'review' }))).toMatch(
      /needs its geo fence/,
    );
    expect(issues(exp({ exp_id: 'EX-013', geos: ['EG', 'AE'] }))).toMatch(
      /pricing tests exclude GCC geos \(AE\)/,
    );
    expect(issues(exp({ exp_id: 'EX-013', geos: ['EG', 'JO'] }))).toMatch(
      /EG and MA only \(not JO\)/,
    );
  });

  it('a geo-fenced test cannot run while assignment ignores geo', () => {
    expect(
      issues(exp({ exp_id: 'EX-012', geos: ['EG'], state: 'running' })),
    ).toMatch(/assignment does not filter by geo/);
    expect(issues(exp({ exp_id: 'EX-009', state: 'running' }))).toMatch(
      /pricing test needs a geo fence/,
    );
  });

  it('stored payloads without geos read as null', () => {
    const raw = { ...exp() } as Record<string, unknown>;
    delete raw.geos;
    const r = abSchema.parse({ experiments: [raw] });
    expect(r.experiments[0].geos).toBeNull();
  });
});
