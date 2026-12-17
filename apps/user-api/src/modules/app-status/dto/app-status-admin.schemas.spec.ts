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
