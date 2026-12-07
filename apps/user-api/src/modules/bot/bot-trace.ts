import { synthVelocity } from '@/modules/scoring/golden/golden-builder';
import type { RankName } from '@/modules/config/keys/rank.schema';
import { Samples, TICK_HZ, TICK_MS } from '@/modules/scoring/scoring.types';

import {
  BOT_SKILL_DEFAULTS,
  type BotProfile,
} from '@/modules/config/keys/bot-skill.schema';

export type { BotProfile };

/**
 * Bot driving envelope per rank: the `bot_skill` config defaults (Game Modes
 * #40, server config). A match reads the version its snapshot pinned
 * (`BotService.skillFor`); this table is the fallback.
 */
export const BOT_PROFILES: Readonly<Record<RankName, BotProfile>> =
  BOT_SKILL_DEFAULTS;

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
