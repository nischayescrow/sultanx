/**
 * Telemetry fixtures for the match authority e2e specs (P1 T14/T15; T38
 * extends this for the GDD worked examples). `drive()` turns km/h + slip
 * segments into physically consistent 20 Hz samples (position advances by
 * v·dt every tick); `batches()` cuts them into signed, hash-chained batches.
 */
import {
  batchHash,
  signBatch,
} from '../../src/modules/scoring/contract/batch-signature';
import { synthVelocity } from '../../src/modules/scoring/golden/golden-builder';
import { slipDdeg, speedDkmh } from '../../src/modules/scoring/quantize';
import {
  SAMPLE_KEYS,
  type Samples,
} from '../../src/modules/scoring/scoring.types';

export interface DriveSegment {
  ticks: number;
  kmh: number;
  deg: number;
  flags?: number;
}

export interface DriveOptions {
  /** Start position in cm. */
  x?: number;
  z?: number;
  /** Heading in centi-degrees (held). */
  yawCdeg?: number;
}

export function emptySamples(): Samples {
  return Object.fromEntries(
    SAMPLE_KEYS.map((k) => [k, []]),
  ) as unknown as Samples;
}

/** 20 Hz samples for the segments; each tick holds the state at its end. */
export function drive(
  segments: DriveSegment[],
  opts: DriveOptions = {},
): Samples {
  const yaw = opts.yawCdeg ?? 0;
  let x = opts.x ?? 0;
  let z = opts.z ?? 0;
  const s = emptySamples();
  for (const seg of segments) {
    const { vx, vz } = synthVelocity(seg.kmh, seg.deg, yaw);
    for (let i = 0; i < seg.ticks; i++) {
      x += Math.round(vx / 20);
      z += Math.round(vz / 20);
      s.px.push(x);
      s.py.push(0);
      s.pz.push(z);
      s.vx.push(vx);
      s.vy.push(0);
      s.vz.push(vz);
      s.yaw.push(yaw);
      s.spd.push(speedDkmh(vx, vz));
      s.slip.push(slipDdeg(vx, vz, yaw));
      s.fl.push(seg.flags ?? 0);
      s.thr.push(100);
      s.brk.push(0);
      s.str.push(0);
      s.hb.push(0);
    }
  }
  return s;
}

export function sliceSamples(s: Samples, from: number, to: number): Samples {
  return Object.fromEntries(
    SAMPLE_KEYS.map((k) => [k, s[k].slice(from, to)]),
  ) as unknown as Samples;
}

export type Batch = Record<string, any> & {
  seq: number;
  tick_start: number;
  tick_count: number;
  prev_hash: string | null;
  sig: string;
};

export interface BatchTicket {
  telemetry_key: string;
  claims: { match_id: string; ticket_id: string; slot: number };
}

/** Signs a batch body (adds `sig`). */
export function sign(body: Record<string, any>, key: string): Batch {
  const unsigned = { ...body };
  delete unsigned.sig;
  return { ...unsigned, sig: signBatch(unsigned, key) } as Batch;
}

/**
 * Signed, chained batches covering `samples` from `tickStart`. `extra(i, from, to)`
 * may add `events`, `observed` or `hud` to batch i before it is signed.
 */
export function batches(
  t: BatchTicket,
  samples: Samples,
  opts: {
    tickStart?: number;
    batchTicks?: number;
    firstSeq?: number;
    prevHash?: string | null;
    extra?: (i: number, from: number, to: number) => Record<string, any>;
  } = {},
): Batch[] {
  const size = opts.batchTicks ?? 100;
  const start = opts.tickStart ?? 0;
  const out: Batch[] = [];
  let prev = opts.prevHash ?? null;
  for (let i = 0, off = 0; off < samples.px.length; i++, off += size) {
    const n = Math.min(size, samples.px.length - off);
    const body = {
      v: 1,
      match_id: t.claims.match_id,
      ticket_id: t.claims.ticket_id,
      slot: t.claims.slot,
      seq: (opts.firstSeq ?? 0) + i,
      tick_start: start + off,
      tick_count: n,
      prev_hash: prev,
      samples: sliceSamples(samples, off, off + n),
      events: [],
      observed: [],
      ...(opts.extra?.(i, start + off, start + off + n) ?? {}),
    };
    const batch = sign(body, t.telemetry_key);
    out.push(batch);
    prev = batchHash(batch);
  }
  return out;
}

export { batchHash };
