import { BadRequestException } from '@nestjs/common';
import {
  AB_FTU03_SCHEME_PARAM,
  AB_FTUE_LADDER_PARAM,
  type AbExperiment,
} from '@/modules/config/keys/ab.schema';
import {
  AbClientExposureService,
  isClientExperiment,
} from './ab-client-exposure.service';

/** BF26: `POST /analytics/exposure` (A/B API `/v1/exp/exposure`, server-verified). */
const exp = (
  exp_id: string,
  params: Record<string, unknown>,
  unit: AbExperiment['unit'] = 'user',
): AbExperiment =>
  ({
    exp_id,
    name: exp_id,
    layer: 'LY-04',
    unit,
    state: 'running',
    traffic_bp: 5_000,
    geos: null,
    switchback: null,
    variants: [
      { id: 'A', control: true, weight_bp: 5_000, params: {} },
      { id: 'B', control: false, weight_bp: 5_000, params },
    ],
  }) as AbExperiment;

const EX001 = exp('EX-001', { [AB_FTUE_LADDER_PARAM]: [7, 12, 18, 25] });
const EX002 = exp('EX-002', { [AB_FTU03_SCHEME_PARAM]: 'steering_wheel' });
const EX026 = exp('EX-026', { 'store.souk_catalog_enabled': false });

function setup(opts: { arm?: { variant: string } | null; holdout?: boolean }) {
  const rows: { expId: string; variant: string; at: Date }[] = [];
  const config = {
    get: jest.fn(async () => ({ experiments: [EX001, EX002, EX026] })),
  };
  const ab = {
    experimentFor: jest.fn(async () =>
      opts.arm ? { ...opts.arm, params: {}, paused: false } : null,
    ),
    holdoutFor: jest.fn(async () => opts.holdout ?? false),
  };
  const exposures = {
    exposeOnce: jest.fn(async (_u: string, expId: string, variant: string) => {
      if (rows.some((r) => r.expId === expId)) return false;
      rows.push({ expId, variant, at: new Date() });
      return true;
    }),
  };
  const repo = { find: jest.fn(async () => ({ exposures: rows })) };
  const svc = new AbClientExposureService(
    config as never,
    ab as never,
    exposures as never,
    repo as never,
  );
  return { svc, exposures };
}

describe('AbClientExposureService', () => {
  it('only user tests whose arms change client.* params are client-exposed', () => {
    expect(isClientExperiment(EX001)).toBe(true);
    expect(isClientExperiment(EX002)).toBe(true);
    expect(isClientExperiment(EX026)).toBe(false);
    expect(isClientExperiment(exp('EX-099', {}))).toBe(false);
    expect(isClientExperiment(exp('EX-099', { 'client.x': 1 }, 'room'))).toBe(
      false,
    );
  });

  it('logs the server-side arm once and returns ab_group', async () => {
    const { svc, exposures } = setup({ arm: { variant: 'B' } });
    const first = await svc.expose('u1', 'EX-002');
    expect(first).toMatchObject({
      exp_id: 'EX-002',
      variant: 'B',
      exposed: true,
      ab_group: 'EX-002:B',
      exposures: [{ exp_id: 'EX-002', variant: 'B' }],
    });
    const again = await svc.expose('u1', 'EX-002');
    expect(again).toMatchObject({ variant: 'B', exposed: false });
    expect(exposures.exposeOnce).toHaveBeenCalledWith('u1', 'EX-002', 'B');
  });

  it('global holdout is exposed as "holdout"', async () => {
    const { svc } = setup({ arm: null, holdout: true });
    expect(await svc.expose('u1', 'EX-001')).toMatchObject({
      variant: 'holdout',
      exposed: true,
    });
  });

  it('not in the test / paused / registry down: no exposure, control', async () => {
    const { svc, exposures } = setup({ arm: null });
    expect(await svc.expose('u1', 'EX-001')).toMatchObject({
      variant: null,
      exposed: false,
      ab_group: null,
    });
    expect(exposures.exposeOnce).not.toHaveBeenCalled();
  });

  it('a server-exposed or unknown experiment is refused', async () => {
    const { svc } = setup({ arm: { variant: 'B' } });
    for (const id of ['EX-026', 'EX-404']) {
      await expect(svc.expose('u1', id)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
  });
});
