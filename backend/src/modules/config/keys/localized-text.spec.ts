import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { localizedText, pickText } from './localized-text';
import { PROSPERITY_DEFAULTS, prosperitySchema } from './prosperity.schema';
import {
  LOBBY_DEFAULTS,
  lobbySchema,
  upgradeStoredLobby,
} from './lobby.schema';
import { CONFIG_REGISTRY } from './registry';
import { AB_DEFAULTS, type AbConfig } from './ab.schema';

describe('localized config text (Phase 1: ar optional)', () => {
  const text = localizedText(50);

  it('stores missing or blank ar as null and requires en', () => {
    expect(text.parse({ en: 'Back soon' })).toEqual({
      en: 'Back soon',
      ar: null,
    });
    expect(text.parse({ en: 'Back soon', ar: '  ' }).ar).toBeNull();
    expect(text.parse({ en: 'a', ar: ' ب ' }).ar).toBe('ب');
    expect(text.safeParse({ ar: 'ب' }).success).toBe(false);
    expect(text.safeParse({ en: 'a', ar: null, fr: 'x' }).success).toBe(false);
  });

  it('Arabic falls back to English while ar is empty', () => {
    expect(pickText({ en: 'E', ar: null }, Language.ARABIC)).toBe('E');
    expect(pickText({ en: 'E', ar: 'ع' }, Language.ARABIC)).toBe('ع');
    expect(pickText({ en: 'E', ar: 'ع' }, Language.ENGLISH)).toBe('E');
    expect(pickText(null, Language.ARABIC)).toBeNull();
  });

  it('prosperity statement and lobby mode-off message accept EN only', () => {
    const p = prosperitySchema.safeParse({
      ...PROSPERITY_DEFAULTS,
      changes: [
        {
          index: 1.05,
          effective_from: '2027-01-01T00:00:00.000Z',
          emergency: false,
          statement: { en: 'Treasury up 5 %' },
          disclosure: null,
        },
      ],
    });
    expect(p.success && p.data.changes[0].statement.ar).toBeNull();

    const lobby = structuredClone(LOBBY_DEFAULTS);
    lobby.modes.dhc_long.message = { en: 'Coming soon', ar: null };
    expect(lobbySchema.safeParse(lobby).success).toBe(true);
  });

  it('lobby: bot-fill wait is per mode and queue_timeout_s is gone', () => {
    const old = structuredClone(LOBBY_DEFAULTS) as unknown as Record<
      string,
      unknown
    >;
    old.bot_fill_wait_s = 30;
    expect(lobbySchema.safeParse(old).success).toBe(false);
    // A version stored before MF1 still reads (old snapshots, rollback views).
    const upgraded = lobbySchema.safeParse(upgradeStoredLobby(old));
    expect(
      upgraded.success && upgraded.data.modes.dhc_long.bot_fill_wait_s,
    ).toBe(30);
    const elim = structuredClone(LOBBY_DEFAULTS);
    elim.modes.elimination.bot_fill_wait_s = 45;
    expect(lobbySchema.safeParse(elim).success).toBe(true);
  });
});

describe('registry approval rules (admin decisions 2026-10-22)', () => {
  const exp = (
    risk: 'low' | 'high' | null,
  ): AbConfig['experiments'][number] => ({
    exp_id: 'EX-013',
    name: 'Price test',
    layer: 'LY-03',
    unit: 'user',
    state: 'draft',
    risk_tier: risk,
    traffic_bp: 1_000,
    variants: [
      { id: 'a', control: true, weight_bp: 5_000, params: {} },
      {
        id: 'b',
        control: false,
        weight_bp: 5_000,
        params: { 'flags.x': true },
      },
    ],
  });

  it('High-tier A/B changes need LEAD; Low-tier ones do not', () => {
    const rule = CONFIG_REGISTRY.ab.approval!;
    expect(rule({ experiments: [exp('high')] }, AB_DEFAULTS)).toBe(
      'High-tier A/B: EX-013',
    );
    expect(rule({ experiments: [exp('low')] }, AB_DEFAULTS)).toBeNull();
    expect(
      rule({ experiments: [exp('high')] }, { experiments: [exp('high')] }),
    ).toBeNull();
  });

  describe('BF68 B4: stopping a High-tier test needs no LEAD', () => {
    const rule = () => CONFIG_REGISTRY.ab.approval!;
    const running = () => ({ ...exp('high'), state: 'running' as const });
    const live = () => ({ experiments: [running()] });
    const to = (patch: object) => ({
      experiments: [{ ...running(), ...patch }],
    });

    it('pause (or stop) with nothing else changed: no approval', () => {
      expect(rule()(to({ state: 'paused' }), live())).toBeNull();
      expect(rule()(to({ state: 'concluded' }), live())).toBeNull();
      // paused → concluded is also a stop
      const paused = {
        experiments: [{ ...running(), state: 'paused' as const }],
      };
      expect(rule()(to({ state: 'concluded' }), paused)).toBeNull();
    });

    it('resume, ramp up, and every other change still need LEAD', () => {
      const paused = {
        experiments: [{ ...running(), state: 'paused' as const }],
      };
      expect(rule()(to({ state: 'running' }), paused)).toBe(
        'High-tier A/B: EX-013',
      );
      expect(rule()(to({ traffic_bp: 2_000 }), live())).toBe(
        'High-tier A/B: EX-013',
      );
      expect(rule()(to({ name: 'Renamed' }), live())).toBe(
        'High-tier A/B: EX-013',
      );
      expect(rule()(to({ state: 'rolled_out' }), live())).toBe(
        'High-tier A/B: EX-013',
      );
    });

    it('a pause together with another edit in the same save needs LEAD', () => {
      expect(rule()(to({ state: 'paused', traffic_bp: 500 }), live())).toBe(
        'High-tier A/B: EX-013',
      );
      expect(rule()(to({ state: 'paused', name: 'Renamed' }), live())).toBe(
        'High-tier A/B: EX-013',
      );
    });

    it('a stop does not hide another High-tier change in the same save', () => {
      const other = {
        ...exp('high'),
        exp_id: 'EX-014',
        state: 'draft' as const,
      };
      const next = {
        experiments: [{ ...running(), state: 'paused' as const }, other],
      };
      expect(rule()(next, live())).toBe('High-tier A/B: EX-014');
    });
  });

  it('Prosperity is edited by LIVE_OPS and always approved', () => {
    expect(CONFIG_REGISTRY.prosperity.editors).toEqual([2]);
    expect(
      CONFIG_REGISTRY.prosperity.approval!(
        PROSPERITY_DEFAULTS,
        PROSPERITY_DEFAULTS,
      ),
    ).toBe('Prosperity Index change');
  });
});
