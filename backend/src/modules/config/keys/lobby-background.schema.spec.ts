import { CONFIG_KEY_MODULE } from '@/modules/admin-audit/audit-module';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  LOBBY_BACKGROUND_DEFAULT_KEY,
  LOBBY_BACKGROUND_DEFAULTS,
  LOBBY_BACKGROUNDS,
  liveLobbyBackground,
  lobbyBackgroundSchema,
  nextLobbyBackground,
  type LobbyBackgroundConfig,
} from './lobby-background.schema';
import { CONFIG_REGISTRY } from './registry';

const PLAZA = LOBBY_BACKGROUND_DEFAULT_KEY;
const at = (iso: string) => new Date(iso);
let n = 0;
const win = (
  start_at: string,
  end_at: string,
  key = PLAZA,
  id = `s${++n}`,
) => ({
  id,
  key,
  start_at,
  end_at,
});

describe('lobby_background config key (Lobby Config #33–35, ADM-51; BF42)', () => {
  it('the 5 backgrounds in the build, Desert Plaza first and default', () => {
    expect(LOBBY_BACKGROUNDS).toEqual([
      { key: 'lobby_bg_desert_plaza', name: 'Desert Plaza' },
      { key: 'lobby_bg_desert_road', name: 'Desert Road' },
      { key: 'lobby_bg_corniche', name: 'Corniche' },
      { key: 'lobby_bg_desert_crown', name: 'Desert Crown · Royal Circuit' },
      { key: 'lobby_bg_night_falcon', name: 'Night Falcon · City of Lights' },
    ]);
    expect(PLAZA).toBe('lobby_bg_desert_plaza');
  });

  it('defaults: Desert Plaza manual, no schedules; Live Ops edits, no approval, optional reason', () => {
    expect(LOBBY_BACKGROUND_DEFAULTS).toEqual({
      manual_key: 'lobby_bg_desert_plaza',
      schedules: [],
    });
    const def = CONFIG_REGISTRY.lobby_background;
    expect(def.defaults).toBe(LOBBY_BACKGROUND_DEFAULTS);
    expect(def.editors).toEqual([UserRole.LIVE_OPS]);
    expect('approval' in def).toBe(false); // #11: one admin can act alone
    expect('reasonRequired' in def).toBe(false); // #10: reason optional
    expect(CONFIG_KEY_MODULE.lobby_background).toBe('liveops');
    expect(
      lobbyBackgroundSchema.safeParse(LOBBY_BACKGROUND_DEFAULTS).success,
    ).toBe(true);
  });

  it('only keys in the build (no upload, #33); later backgrounds are refused', () => {
    for (const key of LOBBY_BACKGROUNDS.map((b) => b.key)) {
      expect(
        lobbyBackgroundSchema.safeParse({ manual_key: key, schedules: [] })
          .success,
      ).toBe(true);
    }
    expect(
      lobbyBackgroundSchema.safeParse({
        manual_key: 'lobby_bg_dune_ascent', // Open Items #1: later
        schedules: [],
      }).success,
    ).toBe(false);
    expect(
      lobbyBackgroundSchema.safeParse({
        manual_key: PLAZA,
        schedules: [
          win(
            '2027-01-01T00:00:00.000Z',
            '2027-01-31T21:00:00.000Z',
            'lobby_bg_sandstorm_trial',
          ),
        ],
      }).success,
    ).toBe(false);
    expect(
      lobbyBackgroundSchema.safeParse({ manual_key: '', schedules: [] })
        .success,
    ).toBe(false);
  });

  it('a schedule needs an id and its end after its start; extra fields are refused', () => {
    const parse = (schedules: unknown[]) =>
      lobbyBackgroundSchema.safeParse({ manual_key: PLAZA, schedules }).success;
    expect(
      parse([win('2027-02-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z')]),
    ).toBe(false);
    expect(
      parse([win('2027-02-02T00:00:00.000Z', '2027-02-01T00:00:00.000Z')]),
    ).toBe(false);
    expect(
      parse([
        {
          ...win('2027-02-01T00:00:00.000Z', '2027-02-02T00:00:00.000Z'),
          art: 'x',
        },
      ]),
    ).toBe(false);
    expect(parse([win('not a date', '2027-02-02T00:00:00.000Z')])).toBe(false);
    expect(
      parse([
        win('2027-02-01T00:00:00.000Z', '2027-02-02T00:00:00.000Z', PLAZA, ''),
      ]),
    ).toBe(false);
    expect(
      lobbyBackgroundSchema.safeParse({
        ...LOBBY_BACKGROUND_DEFAULTS,
        upload_url: 'https://example.invalid/bg.png',
      }).success,
    ).toBe(false);
  });

  it('takes the spec example: Asia/Riyadh offsets, Feb Desert Crown + Mar Night Falcon', () => {
    const res = lobbyBackgroundSchema.safeParse({
      manual_key: PLAZA,
      schedules: [
        win(
          '2027-02-01T00:00:00+03:00',
          '2027-02-28T23:59:59+03:00',
          'lobby_bg_desert_crown',
        ),
        win(
          '2027-03-01T00:00:00+03:00',
          '2027-03-31T23:59:59+03:00',
          'lobby_bg_night_falcon',
        ),
      ],
    });
    expect(res.success).toBe(true);
    // 2027-02-01 00:00 Riyadh = 2027-01-31 21:00 UTC
    expect(
      liveLobbyBackground(res.data, at('2027-01-31T20:59:59.000Z')).key,
    ).toBe(PLAZA);
    expect(
      liveLobbyBackground(res.data, at('2027-01-31T21:00:00.000Z')).key,
    ).toBe('lobby_bg_desert_crown');
    expect(
      liveLobbyBackground(res.data, at('2027-02-28T21:00:00.000Z')).key,
    ).toBe('lobby_bg_night_falcon');
  });

  it('refuses overlapping schedules (#34), in any order; back to back is fine', () => {
    const jan = win('2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z');
    const feb = win('2027-02-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z');
    const midJan = win('2027-01-15T00:00:00.000Z', '2027-01-20T00:00:00.000Z');
    const lateJan = win('2027-01-31T00:00:00.000Z', '2027-02-02T00:00:00.000Z');
    const janAgain = { ...jan, id: 'other' };
    // Riyadh offset: 01 Feb 02:00 +03:00 = 31 Jan 23:00 UTC, inside jan
    const offset = win(
      '2027-02-01T02:00:00+03:00',
      '2027-02-05T00:00:00+03:00',
    );

    const ok = lobbyBackgroundSchema.safeParse({
      manual_key: PLAZA,
      schedules: [feb, jan],
    });
    expect(ok.success).toBe(true);

    for (const schedules of [
      [jan, midJan],
      [midJan, jan],
      [feb, jan, lateJan],
      [jan, janAgain],
      [jan, offset],
    ]) {
      const res = lobbyBackgroundSchema.safeParse({
        manual_key: PLAZA,
        schedules,
      });
      expect(res.success).toBe(false);
      expect(res.error?.issues[0].message).toMatch(/cannot overlap/);
      expect(res.error?.issues[0].path[0]).toBe('schedules');
    }
  });

  it('refuses a schedule id used twice', () => {
    const res = lobbyBackgroundSchema.safeParse({
      manual_key: PLAZA,
      schedules: [
        win('2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z', PLAZA, 'a'),
        win('2027-02-01T00:00:00.000Z', '2027-02-02T00:00:00.000Z', PLAZA, 'a'),
      ],
    });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].message).toMatch(/used twice/);
  });

  describe('live background (#34)', () => {
    // Resolution does not check the build list, so two keys tell the sources apart.
    const config = {
      manual_key: 'manual_bg',
      schedules: [
        win(
          '2027-01-01T00:00:00.000Z',
          '2027-02-01T00:00:00.000Z',
          'jan_bg',
          'jan',
        ),
        win(
          '2027-03-01T00:00:00.000Z',
          '2027-04-01T00:00:00.000Z',
          'mar_bg',
          'mar',
        ),
      ],
    } as LobbyBackgroundConfig;

    it('the manual background shows when no schedule is live', () => {
      expect(
        liveLobbyBackground(config, at('2026-12-31T23:59:59.999Z')),
      ).toEqual({
        key: 'manual_bg',
        source: 'manual',
        schedule_id: null,
        ends_at: null,
      });
    });

    it('a live schedule overrides the manual background, from its start', () => {
      expect(
        liveLobbyBackground(config, at('2027-01-01T00:00:00.000Z')),
      ).toEqual({
        key: 'jan_bg',
        source: 'schedule',
        schedule_id: 'jan',
        ends_at: '2027-02-01T00:00:00.000Z',
      });
      expect(
        liveLobbyBackground(config, at('2027-01-20T10:00:00.000Z')).key,
      ).toBe('jan_bg');
    });

    it('the manual background returns when the schedule ends (end exclusive)', () => {
      expect(
        liveLobbyBackground(config, at('2027-02-01T00:00:00.000Z')),
      ).toEqual({
        key: 'manual_bg',
        source: 'manual',
        schedule_id: null,
        ends_at: null,
      });
      expect(
        liveLobbyBackground(config, at('2027-03-15T00:00:00.000Z')).key,
      ).toBe('mar_bg');
      expect(
        liveLobbyBackground(config, at('2027-04-01T00:00:00.000Z')).source,
      ).toBe('manual');
    });

    it('no config → Desert Plaza', () => {
      expect(liveLobbyBackground(null, at('2027-01-01T00:00:00.000Z'))).toEqual(
        {
          key: PLAZA,
          source: 'manual',
          schedule_id: null,
          ends_at: null,
        },
      );
    });

    it('next schedule = the earliest one not started yet', () => {
      expect(
        nextLobbyBackground(config, at('2026-12-01T00:00:00.000Z'))?.key,
      ).toBe('jan_bg');
      expect(
        nextLobbyBackground(config, at('2027-01-05T00:00:00.000Z'))?.key,
      ).toBe('mar_bg');
      expect(
        nextLobbyBackground(config, at('2027-03-05T00:00:00.000Z')),
      ).toBeNull();
    });
  });
});
