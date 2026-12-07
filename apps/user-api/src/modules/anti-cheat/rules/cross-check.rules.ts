import { SampleFlag, TICK_MS } from '@/modules/scoring/scoring.types';
import type { AntiCheatThresholds } from './thresholds';
import { Finding, indexAt, RuleId, SlotData, Verdict } from './types';

const INACTIVE = SampleFlag.INACTIVE;

/**
 * Observation cross-check (H-D1, §2.5): each client's 2 Hz view of another
 * slot is compared with that slot's own telemetry at the best lag within
 * 500 ms. More than 10 % of samples over 8 m → HOLD for both slots; the
 * caller holds the whole match (A-8). Slots without telemetry (AI) are skipped.
 */
export function observationRule(
  slots: SlotData[],
  th: AntiCheatThresholds,
): Map<number, Finding[]> {
  const out = new Map<number, Finding[]>();
  const add = (slot: number, finding: Finding) => {
    const list = out.get(slot) ?? [];
    list.push(finding);
    out.set(slot, list);
  };
  const maxLag = Math.floor(th.observation_divergence.max_lag_ms / TICK_MS);
  const limit = th.observation_divergence.dist_cm;

  for (const observer of slots) {
    const byTarget = new Map<
      number,
      { tick: number; px: number; pz: number }[]
    >();
    for (const b of observer.batches) {
      for (const o of b.observed) {
        const list = byTarget.get(o.slot) ?? [];
        list.push(o);
        byTarget.set(o.slot, list);
      }
    }
    for (const [targetSlot, obs] of byTarget) {
      const target = slots.find((x) => x.slot === targetSlot);
      if (!target) continue;
      const t = target.timeline;
      let best: { lag: number; dists: number[]; mean: number } | null = null;
      for (let lag = 0; lag <= maxLag; lag++) {
        const dists: number[] = [];
        for (const o of obs) {
          const i = indexAt(t, o.tick - lag, INACTIVE);
          if (i < 0) continue;
          dists.push(
            Math.hypot(o.px - t.samples.px[i], o.pz - t.samples.pz[i]),
          );
        }
        if (dists.length === 0) continue;
        const mean = dists.reduce((a, b) => a + b, 0) / dists.length;
        if (!best || mean < best.mean) best = { lag, dists, mean };
      }
      if (!best) continue;
      const ratio =
        best.dists.filter((d) => d > limit).length / best.dists.length;
      if (ratio > th.observation_divergence.max_breach_ratio) {
        const finding: Finding = {
          rule: RuleId.OBSERVATION_DIVERGENCE,
          verdict: Verdict.HOLD,
          detail: `slot ${observer.slot} sees slot ${targetSlot} > ${limit / 100} m off on ${(ratio * 100).toFixed(1)}% (lag ${best.lag * TICK_MS} ms)`,
        };
        add(observer.slot, finding);
        add(targetSlot, finding);
      }
    }
  }
  return out;
}

/**
 * Car-to-car contact inferred from positions (§2.2, §2.5): two slots within
 * `car_contact_radius_cm` on the same tick both get HIT_CAR, which breaks a
 * drift exactly like a reported contact. Mutates `fl` per slot; returns the
 * number of contact ticks added.
 */
export function impliedContacts(
  slots: SlotData[],
  fl: Map<number, number[]>,
  th: AntiCheatThresholds,
): number {
  const r2 = th.car_contact_radius_cm ** 2;
  let added = 0;
  for (let a = 0; a < slots.length; a++) {
    for (let b = a + 1; b < slots.length; b++) {
      const A = slots[a].timeline;
      const B = slots[b].timeline;
      const flA = fl.get(slots[a].slot)!;
      const flB = fl.get(slots[b].slot)!;
      const from = Math.max(A.tick_start, B.tick_start);
      const to = Math.min(
        A.tick_start + A.samples.fl.length,
        B.tick_start + B.samples.fl.length,
      );
      for (let tick = from; tick < to; tick++) {
        const i = indexAt(A, tick, INACTIVE);
        const j = indexAt(B, tick, INACTIVE);
        if (i < 0 || j < 0) continue;
        const d2 =
          (A.samples.px[i] - B.samples.px[j]) ** 2 +
          (A.samples.py[i] - B.samples.py[j]) ** 2 +
          (A.samples.pz[i] - B.samples.pz[j]) ** 2;
        if (d2 > r2) continue;
        if (!(flA[i] & SampleFlag.HIT_CAR) || !(flB[j] & SampleFlag.HIT_CAR)) {
          added++;
        }
        flA[i] |= SampleFlag.HIT_CAR;
        flB[j] |= SampleFlag.HIT_CAR;
      }
    }
  }
  return added;
}
