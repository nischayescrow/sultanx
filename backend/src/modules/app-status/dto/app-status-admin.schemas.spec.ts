import {
  emergencyBody,
  parseBody,
  reasonBody,
  releaseBody,
  scheduleBody,
  versionPolicyPatchBody,
} from './app-status-admin.schemas';

/** BF68 item 5: an empty reason is accepted on every maintenance / version call. */
describe('app-status admin bodies: reason is optional', () => {
  const message = { en: 'Back soon', ar: null };

  it.each(['', '   '])(
    'end / cancel maintenance accept reason %j',
    (reason) => {
      expect(parseBody(reasonBody, { reason })).toEqual({ reason: undefined });
      expect(parseBody(reasonBody, {})).toEqual({});
      expect(parseBody(reasonBody, undefined)).toBeUndefined();
    },
  );

  it('schedule, emergency, version rules and releases accept an empty reason', () => {
    const schedule = parseBody(scheduleBody, {
      start_at: '2027-01-05T20:00:00.000Z',
      message,
      reason: '',
    });
    expect(schedule.reason).toBeUndefined();
    expect(
      parseBody(emergencyBody, { message, reason: ' ' }).reason,
    ).toBeUndefined();
    expect(
      parseBody(versionPolicyPatchBody, { msv: 12, reason: '' }).reason,
    ).toBeUndefined();
    expect(
      parseBody(releaseBody, { build: 12, reason: '' }).reason,
    ).toBeUndefined();
  });

  it('a typed reason is kept (trimmed) and still capped at 500', () => {
    expect(parseBody(reasonBody, { reason: '  done  ' })).toEqual({
      reason: 'done',
    });
    expect(() => parseBody(reasonBody, { reason: 'x'.repeat(501) })).toThrow();
    expect(
      parseBody(reasonBody, { reason: 'x'.repeat(500) })?.reason,
    ).toHaveLength(500);
  });
});

/** BF80: the banner lead is 1 hour at most; an old admin build is not refused. */
describe('app-status admin bodies: banner_lead_s (BF80)', () => {
  const base = {
    start_at: '2027-01-05T20:00:00.000Z',
    message: { en: 'Back soon', ar: null },
  };

  it('null and 30 days count as 3600, 300–3600 stay, left out stays unset', () => {
    expect(
      parseBody(scheduleBody, { ...base, banner_lead_s: null }).banner_lead_s,
    ).toBe(3_600);
    expect(
      parseBody(scheduleBody, { ...base, banner_lead_s: 30 * 86_400 })
        .banner_lead_s,
    ).toBe(3_600);
    expect(
      parseBody(scheduleBody, { ...base, banner_lead_s: 1_800 }).banner_lead_s,
    ).toBe(1_800);
    expect(parseBody(scheduleBody, base).banner_lead_s).toBeUndefined();
  });

  it('below 300 is refused', () => {
    expect(() =>
      parseBody(scheduleBody, { ...base, banner_lead_s: 299 }),
    ).toThrow();
  });
});
