import { ANALYTICS_ATTRIBUTION_DEFAULTS } from '@/modules/config/keys/analytics-attribution.schema';
import {
  abGroupOf,
  AnalyticsIdentityService,
  CACHE_TTL_MS,
  GA4_USER_PROP_MAX,
} from './analytics-identity.service';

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

describe('AnalyticsIdentityService (Nischay review #4, #5)', () => {
  const uid = '64b000000000000000000001';
  function make(flag: { on: boolean }) {
    const repo = {
      report: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue({
        uaSource: null,
        exposures: [],
        instances: [{ appInstanceId: 'abcdef0123456789', platform: 0 }],
      }),
    };
    const users = {
      findById: jest.fn(() => ({
        lean: () => Promise.resolve({ isTestAccount: flag.on }),
      })),
    };
    const config = {
      get: jest.fn().mockResolvedValue(ANALYTICS_ATTRIBUTION_DEFAULTS),
    };
    const clock = { now: () => new Date('2026-11-25T10:00:00Z') };
    const svc = new AnalyticsIdentityService(
      repo as never,
      clock as never,
      users as never,
      config as never,
    );
    return { svc, repo };
  }

  it('a blank utm_source is not reported: ua_source stays open', async () => {
    const { svc, repo } = make({ on: false });
    for (const utm of ['', '   ']) {
      const out = await svc.report(uid, {
        app_instance_id: 'abcdef0123456789',
        platform: 0,
        utm_source: utm,
      });
      expect(out).toEqual({ ua_source: null, ua_source_set: false });
    }
    expect(repo.report.mock.calls.map((c) => c[1].uaSource)).toEqual([
      null,
      null,
    ]);
    const meta = await svc.report(uid, {
      app_instance_id: 'abcdef0123456789',
      platform: 0,
      utm_source: 'META',
    });
    expect(meta).toEqual({ ua_source: 'meta', ua_source_set: true });
  });

  it('a changed test flag reaches is_test_account within the cache TTL', async () => {
    const flag = { on: false };
    const { svc } = make(flag);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      expect((await svc.lookup(uid))?.isTestAccount).toBe(false);
      flag.on = true;
      now.mockReturnValue(1_000_000 + CACHE_TTL_MS - 1);
      expect((await svc.lookup(uid))?.isTestAccount).toBe(false);
      now.mockReturnValue(1_000_000 + CACHE_TTL_MS);
      expect((await svc.lookup(uid))?.isTestAccount).toBe(true);
    } finally {
      now.mockRestore();
    }
  });
});
