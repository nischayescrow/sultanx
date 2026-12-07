import { synthVelocity } from '@/modules/scoring/golden/golden-builder';
import { slipDdeg, speedDkmh } from '@/modules/scoring/quantize';
import { SAMPLE_KEYS, type Samples } from '@/modules/scoring/scoring.types';
import type { SlotBatch, SlotData } from '../rules/types';

export interface Seg {
  ticks: number;
  kmh: number;
  deg: number;
  flags?: number;
}

/** Physically consistent 20 Hz samples (position += v·dt each tick). Specs only. */
export function drive(
  segs: Seg[],
  start: { x?: number; z?: number } = {},
): Samples {
  const s = Object.fromEntries(
    SAMPLE_KEYS.map((k) => [k, []]),
  ) as unknown as Samples;
  let x = start.x ?? 0;
  let z = start.z ?? 0;
  for (const seg of segs) {
    const { vx, vz } = synthVelocity(seg.kmh, seg.deg, 0);
    for (let i = 0; i < seg.ticks; i++) {
      x += Math.round(vx / 20);
      z += Math.round(vz / 20);
      s.px.push(x);
      s.py.push(0);
      s.pz.push(z);
      s.vx.push(vx);
      s.vy.push(0);
      s.vz.push(vz);
      s.yaw.push(0);
      s.spd.push(speedDkmh(vx, vz));
      s.slip.push(slipDdeg(vx, vz, 0));
      s.fl.push(seg.flags ?? 0);
      s.thr.push(100);
      s.brk.push(0);
      s.str.push(0);
      s.hb.push(0);
    }
  }
  return s;
}

/** SlotData with one batch per `batchTicks` (received on time). */
export function slotData(
  slot: number,
  samples: Samples,
  opts: {
    startedAt?: Date;
    batchTicks?: number;
    hud?: (i: number) => number | null;
    observed?: SlotBatch['observed'];
    clientSummary?: SlotData['clientSummary'];
    ingestFlags?: string[];
  } = {},
): SlotData {
  const size = opts.batchTicks ?? 100;
  const started = opts.startedAt ?? new Date(0);
  const batches: SlotBatch[] = [];
  for (let off = 0, i = 0; off < samples.px.length; off += size, i++) {
    const n = Math.min(size, samples.px.length - off);
    const hud = opts.hud?.(i);
    batches.push({
      tickStart: off,
      tickCount: n,
      receivedAt: new Date(started.getTime() + (off + n) * 50),
      hud: hud === null || hud === undefined ? null : { points_total: hud },
      observed: i === 0 ? (opts.observed ?? []) : [],
    });
  }
  return {
    slot,
    userId: `00000000000000000000000${slot}`,
    ticketId: `01J000000000000000000000T${slot}`,
    timeline: { tick_start: 0, samples },
    batches,
    ingestFlags: opts.ingestFlags ?? [],
    clientSummary: opts.clientSummary ?? null,
  };
}
