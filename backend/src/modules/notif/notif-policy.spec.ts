import {
  NOTIF_GUARDRAILS_DEFAULTS,
  notifGuardrailsSchema,
  upgradeStoredNotifGuardrails,
} from '@/modules/config/keys/notif-guardrails.schema';
import { inRamadan } from '@/modules/config/keys/calendar-windows.schema';
import { inGlobalHoldout } from '@/modules/config/ab.service';
import {
  abArm,
  decide,
  inNotifHoldout,
  localClock,
  localInstant,
  type PolicyInput,
  type RecentPush,
  zoneOf,
} from './notif-policy';
import { NotifCategory, SuppressReason } from './types/notif.types';
import { isCapExempt, priorityBand } from './notif.catalog';

const H = 60 * 60 * 1000;

/** 2026-11-04 (Wednesday) at `hhmm` in `zone`. */
const at = (hhmm: string, zone = 'Asia/Riyadh') =>
  localInstant('2026-11-04', hhmm, zone);

function input(over: Partial<PolicyInput> = {}): PolicyInput {
  return {
    now: at('12:00'),
    zone: 'Asia/Riyadh',
    nt: 'NT-010',
    daily: false,
    capExempt: false,
    priorityBand: 1,
    category: NotifCategory.LIVEOPS,
    guardrails: NOTIF_GUARDRAILS_DEFAULTS,
    history: [],
    fatigued: false,
    overlapWeek: false,
    ramadan: false,
    ...over,
  };
}

const sent = (nt: string, when: Date, band = 2, capExempt = false): RecentPush => ({
  nt,
  at: when,
  priorityBand: band,
  capExempt,
});

describe('notif policy (Notifications Guardrails)', () => {
  describe('local clock', () => {
    it('reads the Captain zone: GST, CET and PST', () => {
      const now = new Date('2026-11-04T20:30:00Z');
      expect(localClock(now, 'Asia/Dubai').minutes).toBe(30); // 00:30 GST
      expect(localClock(now, 'Europe/Paris').minutes).toBe(21 * 60 + 30);
      expect(localClock(now, 'America/Los_Angeles').minutes).toBe(12 * 60 + 30);
    });

    it('local week starts on Monday 00:00', () => {
      const c = localClock(at('12:00'), 'Asia/Riyadh');
      expect(c.weekday).toBe(3);
      expect(c.weekStart.toISOString()).toBe('2026-11-01T21:00:00.000Z');
    });

    it('falls back to a fixed offset, then to the fallback zone', () => {
      expect(zoneOf({ tzName: 'Africa/Cairo' }, 'Asia/Riyadh')).toBe('Africa/Cairo');
      expect(zoneOf({ tzName: null, tzOffsetMin: 60 }, 'Asia/Riyadh')).toBe('Etc/GMT-1');
      expect(zoneOf({ tzName: 'Not/AZone' }, 'Asia/Riyadh')).toBe('Asia/Riyadh');
      expect(zoneOf(null, 'Asia/Riyadh')).toBe('Asia/Riyadh');
    });
  });

  describe('quiet hours 23:00–09:00 local', () => {
    it.each(['23:00', '23:59', '02:00', '08:59'])('suppresses at %s and shifts to 09:00', (hhmm) => {
      const d = decide(input({ now: at(hhmm) }));
      expect(d.reason).toBe(SuppressReason.QUIET);
      const expected = hhmm >= '23:00' ? '2026-11-05' : '2026-11-04';
      expect(d.deferUntil?.toISOString()).toBe(
        localInstant(expected, '09:00', 'Asia/Riyadh').toISOString(),
      );
    });

    it('sends at 09:00 and 22:59', () => {
      expect(decide(input({ now: at('09:00') })).reason).toBeNull();
      expect(decide(input({ now: at('22:59') })).reason).toBeNull();
    });

    it('applies in each Captain zone (no push lands 23:00–09:00 anywhere)', () => {
      const now = new Date('2026-11-04T22:30:00Z');
      expect(decide(input({ now, zone: 'Asia/Dubai' })).reason).toBe(SuppressReason.QUIET); // 02:30
      expect(decide(input({ now, zone: 'Europe/Paris' })).reason).toBe(SuppressReason.QUIET); // 23:30
      expect(decide(input({ now, zone: 'America/Los_Angeles' })).reason).toBeNull(); // 14:30
    });

    it('BF28 · Rules #7: transactional pushes are exempt and sent at once (01:00 and 23:30)', () => {
      for (const now of [at('01:00'), at('23:30'), at('08:59')]) {
        const d = decide(input({ now, nt: 'NT-029', capExempt: true, priorityBand: 0 }));
        expect(d.reason).toBeNull();
        expect(d.deferUntil).toBeNull();
      }
      // Marketing-class pushes still wait for 09:00.
      expect(decide(input({ now: at('01:00') })).reason).toBe(SuppressReason.QUIET);
    });

    it.each([
      ['NT-005', null],
      ['NT-018', 'B'],
      ['NT-018', 'C'],
      ['NT-029', null],
      ['NT-030', null],
      ['NT-037', null],
      ['NT-038', null],
      ['NT-039', null],
      ['NT-040', null],
      ['NT-041', null],
    ])('BF28 · %s %s is transactional in the catalog (no quiet hours)', (nt, variant) => {
      expect(isCapExempt(nt, variant)).toBe(true);
      expect(priorityBand(nt, variant)).toBe(0);
      const capExempt = isCapExempt(nt, variant);
      expect(decide(input({ now: at('02:00'), nt, capExempt, priorityBand: 0 })).reason).toBeNull();
    });

    it('BF28 · NT-018 T-1h (variant A) is not transactional: quiet hours still apply', () => {
      expect(isCapExempt('NT-018', 'A')).toBe(false);
      expect(
        decide(input({ now: at('02:00'), nt: 'NT-018', capExempt: isCapExempt('NT-018', 'A') })).reason,
      ).toBe(SuppressReason.QUIET);
    });
  });

  describe('caps 2/day, 6/week', () => {
    it('5 eligible pushes in a day: 2 sent, 3 capped', () => {
      const history: RecentPush[] = [];
      const reasons: (SuppressReason | null)[] = [];
      const times = ['09:00', '13:01', '17:02', '21:03', '22:30'];
      for (let i = 0; i < 5; i++) {
        const now = at(times[i]);
        const d = decide(input({ now, nt: `NT-0${10 + i}`, history }));
        reasons.push(d.reason);
        if (!d.reason) history.push(sent(`NT-0${10 + i}`, now));
      }
      expect(reasons.filter((r) => r === null)).toHaveLength(2);
      expect(reasons.filter((r) => r === SuppressReason.CAP)).toHaveLength(3);
    });

    it('6 per week; 4 when fatigued; 8 in the drop + season-end week', () => {
      const monday = localClock(at('12:00'), 'Asia/Riyadh').weekStart;
      const week = (n: number) =>
        Array.from({ length: n }, (_, i) => sent('NT-0' + (20 + i), new Date(monday.getTime() + (i % 2) * H + 10 * H)));
      expect(decide(input({ history: week(6) })).reason).toBe(SuppressReason.CAP);
      expect(decide(input({ history: week(4), fatigued: true })).reason).toBe(SuppressReason.CAP);
      // Spread so neither the daily cap nor the slot blocks.
      const spread = Array.from({ length: 6 }, (_, i) =>
        sent('NT-0' + (30 + i), new Date(at('12:00').getTime() - (i + 1) * 0.45 * 24 * H)),
      ).filter((r) => r.at >= monday);
      expect(decide(input({ history: spread, overlapWeek: true })).reason).not.toBe(SuppressReason.CAP);
    });

    it('transactional pushes are exempt and do not count', () => {
      const history = [sent('NT-030', at('10:00'), 0, true), sent('NT-030', at('10:30'), 0, true)];
      expect(decide(input({ history })).reason).toBeNull();
      const marketing = [sent('NT-010', at('06:00'), 1), sent('NT-022', at('07:00'), 1)];
      expect(
        decide(input({ nt: 'NT-005', capExempt: true, priorityBand: 0, history: marketing })).reason,
      ).toBeNull();
    });
  });

  describe('priority: one winner per 4-hour slot', () => {
    it('a lower or equal band loses to a recent send (drop beats Daily Reward)', () => {
      const drop = [sent('NT-010', at('10:00'), 1)];
      const d = decide(input({ now: at('11:00'), nt: 'NT-001', daily: true, priorityBand: 1, history: drop }));
      expect(d.reason).toBe(SuppressReason.COLLISION);
    });

    it('a higher band still goes, and the slot frees after 4 h', () => {
      const p2 = [sent('NT-034', at('10:00'), 3)];
      expect(decide(input({ now: at('11:00'), priorityBand: 1, history: p2 })).reason).toBeNull();
      const p1 = [sent('NT-007', at('10:00'), 2)];
      expect(decide(input({ now: at('14:01'), priorityBand: 2, nt: 'NT-033', history: p1 })).reason).toBeNull();
    });
  });

  describe('Ramadan window 19:30–23:30 local', () => {
    it('marketing waits for the window; transactional does not', () => {
      const d = decide(input({ now: at('15:00'), ramadan: true }));
      expect(d.reason).toBe(SuppressReason.RAMADAN);
      expect(d.deferUntil?.toISOString()).toBe(at('19:30').toISOString());
      expect(decide(input({ now: at('20:00'), ramadan: true })).reason).toBeNull();
      expect(
        decide(input({ now: at('15:00'), ramadan: true, capExempt: true, priorityBand: 0 })).reason,
      ).toBeNull();
    });
  });

  describe('BF28 · Rules #9: dedupe key = user + NT + trigger', () => {
    const withRef = (nt: string, triggerRef: string, hoursAgo: number): RecentPush => ({
      ...sent(nt, new Date(at('12:00').getTime() - hoursAgo * H), 1),
      triggerRef,
    });

    it('blocks a repeat of the same NT for the same trigger within 72 h', () => {
      const history = [withRef('NT-017', 'outbid:auction-1', 10)];
      expect(
        decide(input({ nt: 'NT-017', triggerRef: 'outbid:auction-1', history, capExempt: true })).reason,
      ).toBe(SuppressReason.DEDUPE);
    });

    it('lets the same NT through for another trigger (outbid on auction 2 after auction 1)', () => {
      const history = [withRef('NT-017', 'outbid:auction-1', 10)];
      expect(
        decide(input({ nt: 'NT-017', triggerRef: 'outbid:auction-2', history, capExempt: true })).reason,
      ).toBeNull();
    });

    it('the same trigger passes again after 72 h (others) / 20 h (daily types)', () => {
      expect(
        decide(input({ nt: 'NT-017', triggerRef: 't', history: [withRef('NT-017', 't', 73)], capExempt: true })).reason,
      ).toBeNull();
      expect(
        decide(
          input({ nt: 'NT-004', daily: true, triggerRef: 'vault:d1', history: [withRef('NT-004', 'vault:d1', 19)] }),
        ).reason,
      ).toBe(SuppressReason.DEDUPE);
      expect(
        decide(
          input({ nt: 'NT-004', daily: true, triggerRef: 'vault:d1', history: [withRef('NT-004', 'vault:d1', 21)] }),
        ).reason,
      ).toBeNull();
    });

    it('another NT with the same trigger ref is not a duplicate', () => {
      const history = [withRef('NT-013', 'redrop:w3', 1)];
      expect(
        decide(input({ nt: 'NT-012', triggerRef: 'redrop:w3', history, capExempt: true })).reason,
      ).toBeNull();
    });
  });

  describe('dedupe: same NT 20 h (daily) / 72 h (others)', () => {
    it('blocks within the window and passes after', () => {
      const daily = [sent('NT-004', new Date(at('12:00').getTime() - 19 * H), 1)];
      expect(decide(input({ nt: 'NT-004', daily: true, history: daily })).reason).toBe(SuppressReason.DEDUPE);
      const dailyOld = [sent('NT-004', new Date(at('12:00').getTime() - 21 * H), 1)];
      expect(decide(input({ nt: 'NT-004', daily: true, history: dailyOld, priorityBand: 0, capExempt: true })).reason).toBeNull();
      const other = [sent('NT-017', new Date(at('12:00').getTime() - 71 * H), 1)];
      expect(decide(input({ nt: 'NT-017', history: other, capExempt: true })).reason).toBe(SuppressReason.DEDUPE);
    });
  });

  it('BF17: the notification holdout is the A/B global holdout (one 5 % group)', () => {
    const users = Array.from({ length: 4000 }, (_, i) => `user-${i}`);
    // 5 % (the campaign default) = exactly GH, Captain by Captain.
    for (const u of users) expect(inNotifHoldout(u, 5)).toBe(inGlobalHoldout(u));
    const share = users.filter((u) => inNotifHoldout(u, 5)).length / users.length;
    expect(share).toBeGreaterThan(0.035);
    expect(share).toBeLessThan(0.065);
    // Above 5 %: GH plus a sticky slice of the others; 0 = nobody.
    const at20 = users.filter((u) => inNotifHoldout(u, 20));
    expect(users.filter((u) => inGlobalHoldout(u)).every((u) => inNotifHoldout(u, 20))).toBe(true);
    expect(at20.length / users.length).toBeGreaterThan(0.17);
    expect(at20.length / users.length).toBeLessThan(0.23);
    expect(inNotifHoldout(at20[0], 20)).toBe(true);
    expect(users.some((u) => inNotifHoldout(u, 0))).toBe(false);
    expect(abArm('u1', 'c1', 50)).toBe(abArm('u1', 'c1', 50));
  });
});

describe('shared live-ops calendar + guardrail flags (GDD sync 2026-10-23)', () => {
  it('Ramadan mode comes from calendar_windows: dates and SG-14 geos', () => {
    const cfg = {
      ramadan: { from: '2027-02-08T00:00:00.000Z', to: '2027-03-10T00:00:00.000Z', geos: [] as string[] },
      freeze_windows: [],
    };
    expect(inRamadan(cfg, new Date('2027-02-20T12:00:00Z'))).toBe(true);
    expect(inRamadan(cfg, new Date('2027-03-10T00:00:00Z'))).toBe(false);
    const gcc = { ...cfg, ramadan: { ...cfg.ramadan, geos: ['SA', 'AE'] } };
    expect(inRamadan(gcc, new Date('2027-02-20T12:00:00Z'))).toBe(false); // country unknown
    expect(inRamadan(gcc, new Date('2027-02-20T12:00:00Z'), 'SA')).toBe(true);
    expect(inRamadan({ ramadan: null, freeze_windows: [] }, new Date())).toBe(false);
  });

  it('notif_guardrails holds caps, quiet hours and the opt-out window; older rows still read', () => {
    expect(Object.keys(NOTIF_GUARDRAILS_DEFAULTS).sort()).toEqual(
      ['daily_cap', 'error_spike_fail_pct', 'error_spike_min_sends', 'error_spike_window_min', 'opt_out_window_h', 'quiet_hours', 'weekly_cap', 'weekly_cap_fatigued', 'weekly_cap_overlap'],
    );
    const old = { ...NOTIF_GUARDRAILS_DEFAULTS, ramadan_window: { start: '19:30', end: '23:30' }, ramadan_geos: [], dedupe_hours_daily: 20, fallback_tz: 'Asia/Riyadh' };
    expect(notifGuardrailsSchema.safeParse(upgradeStoredNotifGuardrails(old)).success).toBe(true);
    expect(notifGuardrailsSchema.safeParse({ ...NOTIF_GUARDRAILS_DEFAULTS, daily_cap: 3 }).success).toBe(false);
  });

  it('Maulik §103 #4: the opt-out window is a config value, 24 h by default (also for rows stored before it)', () => {
    expect(NOTIF_GUARDRAILS_DEFAULTS.opt_out_window_h).toBe(24);
    const { opt_out_window_h: _omit, ...before } = NOTIF_GUARDRAILS_DEFAULTS;
    void _omit;
    const read = notifGuardrailsSchema.safeParse(upgradeStoredNotifGuardrails(before));
    expect(read.success && read.data.opt_out_window_h).toBe(24);
    expect(notifGuardrailsSchema.safeParse({ ...NOTIF_GUARDRAILS_DEFAULTS, opt_out_window_h: 0 }).success).toBe(false);
  });

  it('Ashish row 13: error spike is over 5 % failed in 15 min, once 500 sends went out (also for rows stored before it)', () => {
    expect(NOTIF_GUARDRAILS_DEFAULTS).toMatchObject({
      error_spike_fail_pct: 5,
      error_spike_window_min: 15,
      error_spike_min_sends: 500,
    });
    const { error_spike_fail_pct: _a, error_spike_window_min: _b, error_spike_min_sends: _c, ...before } = NOTIF_GUARDRAILS_DEFAULTS;
    void [_a, _b, _c];
    const read = notifGuardrailsSchema.safeParse(upgradeStoredNotifGuardrails(before));
    expect(read.success && read.data).toMatchObject({ error_spike_fail_pct: 5, error_spike_window_min: 15, error_spike_min_sends: 500 });
    expect(notifGuardrailsSchema.safeParse({ ...NOTIF_GUARDRAILS_DEFAULTS, error_spike_fail_pct: 0 }).success).toBe(false);
  });
});
