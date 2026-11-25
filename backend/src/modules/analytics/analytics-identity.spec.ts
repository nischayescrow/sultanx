import { abGroupOf, GA4_USER_PROP_MAX } from './analytics-identity.service';

describe('ab_group user property (EV-039)', () => {
  it('joins exposures as EXP:VARIANT, comma-separated, oldest first', () => {
    expect(abGroupOf([])).toBeNull();
    expect(abGroupOf(undefined)).toBeNull();
    expect(
      abGroupOf([
        { expId: 'EX-031', variant: 'B' },
        { expId: 'EX-036', variant: 'A' },
      ]),
    ).toBe('EX-031:B,EX-036:A');
  });

  it('keeps the newest that fit GA4 36 chars', () => {
    const many = ['EX-031', 'EX-032', 'EX-034', 'EX-035', 'EX-036'].map(
      (expId) => ({ expId, variant: 'B' }),
    );
    const out = abGroupOf(many)!;
    expect(out.length).toBeLessThanOrEqual(GA4_USER_PROP_MAX);
    expect(out).toBe('EX-032:B,EX-034:B,EX-035:B,EX-036:B');
  });
});
