import { synthVelocity } from '@/modules/scoring/golden/golden-builder';
import type { RankName } from '@/modules/config/keys/rank.schema';
import { Samples, TICK_HZ, TICK_MS } from '@/modules/scoring/scoring.types';

/**
 * Bot driving envelope per rank (engineering placeholders, not GDD rules:
 * the GDD has no bot skill table; Ashish to tune from soft-launch data).
 * A drift lasts `drift_s`, at a speed in `kmh` and an angle in `deg`; the
 * car straightens for `gap_s` between drifts (angle 5°, no points).
 */
export interface BotProfile {
  kmh: [number, number];
  deg: [number, number];
  drift_s: [number, number];
  gap_s: [number, number];
}

export const BOT_PROFILES: Readonly<Record<RankName, BotProfile>> = {
  salik: { kmh: [45, 90], deg: [25, 65], drift_s: [2, 6], gap_s: [2, 4] },
  saqr: { kmh: [55, 110], deg: [35, 75], drift_s: [3, 8], gap_s: [2, 3] },
  fursan: { kmh: [65, 130], deg: [45, 85], drift_s: [4, 10], gap_s: [1, 3] },
  ameer: { kmh: [80, 150], deg: [55, 95], drift_s: [5, 14], gap_s: [1, 2] },
  malik: { kmh: [95, 170], deg: [65, 100], drift_s: [6, 18], gap_s: [1, 2] },
  sultan_x: {
    kmh: [110, 190],
    deg: [75, 100],
    drift_s: [8, 24],
    gap_s: [1, 2],
  },
};

/** Deterministic 32-bit PRNG (mulberry32): same seed → same trace. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick(rand: () => number, [lo, hi]: [number, number]): number {
  return lo + rand() * (hi - lo);
}

/**
 * Server-authored bot telemetry (P1 T16, Q-1): `(seed, profile, ticks)` →
 * 20 Hz samples that the canonical scorer scores like any player's. Speeds
 * and angles are whole km/h and degrees so the samples quantise exactly.
 */
export function botSamples(
  seed: number,
  profile: BotProfile,
  ticks: number,
): Samples {
  const rand = prng(seed);
  const samples: Samples = {
    px: [],
    py: [],
    pz: [],
    vx: [],
    vy: [],
    vz: [],
    yaw: [],
    spd: [],
    slip: [],
    fl: [],
    thr: [],
    brk: [],
    str: [],
    hb: [],
  };
  const velocity = new Map<string, { vx: number; vz: number }>();
  let x = 0;
  let z = 0;
  let drifting = rand() < 0.5;

  while (samples.vx.length < ticks) {
    const kmh = Math.round(pick(rand, profile.kmh));
    const deg = drifting ? Math.round(pick(rand, profile.deg)) : 5;
    const seconds = pick(rand, drifting ? profile.drift_s : profile.gap_s);
    const length = Math.max(1, Math.round(seconds * TICK_HZ));
    const key = `${kmh}:${deg}`;
    if (!velocity.has(key)) velocity.set(key, synthVelocity(kmh, deg, 0));
    const { vx, vz } = velocity.get(key)!;
    for (let i = 0; i < length && samples.vx.length < ticks; i++) {
      x += (vx * TICK_MS) / 1000;
      z += (vz * TICK_MS) / 1000;
      samples.px.push(Math.round(x));
      samples.py.push(0);
      samples.pz.push(Math.round(z));
      samples.vx.push(vx);
      samples.vy.push(0);
      samples.vz.push(vz);
      samples.yaw.push(0);
      samples.spd.push(kmh * 10);
      samples.slip.push(deg * 10);
      samples.fl.push(0);
      samples.thr.push(100);
      samples.brk.push(0);
      samples.str.push(drifting ? -60 : 0);
      samples.hb.push(0);
    }
    drifting = !drifting;
  }
  return samples;
}
