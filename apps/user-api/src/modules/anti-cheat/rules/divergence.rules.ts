import { slipDdeg, speedDkmh } from '@/modules/scoring/quantize';
import { SampleFlag } from '@/modules/scoring/scoring.types';
import type { AntiCheatThresholds } from './thresholds';
import { Finding, RuleId, SlotData, Verdict } from './types';

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/**
 * Client `spd` / `slip` vs the server's values from velocity + yaw (§2.5):
 * within 3 km/h and 3° on at least 95 % of ticks, else HOLD. Divergence
 * check only; client values never score.
 */
export function clientDivergenceRule(
  data: SlotData,
  th: AntiCheatThresholds,
): Finding[] {
  const s = data.timeline.samples;
  let checked = 0;
  let ok = 0;
  for (let i = 0; i < s.fl.length; i++) {
    if (s.fl[i] & SampleFlag.INACTIVE) continue;
    checked++;
    const spdOk =
      Math.abs(s.spd[i] - speedDkmh(s.vx[i], s.vz[i])) <=
      th.client_divergence.spd_dkmh;
    const slipOk =
      Math.abs(s.slip[i] - slipDdeg(s.vx[i], s.vz[i], s.yaw[i])) <=
      th.client_divergence.slip_ddeg;
    if (spdOk && slipOk) ok++;
  }
  if (checked === 0 || ok / checked >= th.client_divergence.min_ok_ratio) {
    return [];
  }
  return [
    {
      rule: RuleId.CLIENT_DIVERGENCE,
      verdict: Verdict.HOLD,
      detail: `client spd/slip agree on ${pct(ok / checked)} of ticks`,
    },
  ];
}

/** True when the client value is more than `ratio` away from the server's. */
export function pointsDiverge(
  client: number,
  server: number,
  ratio: number,
): boolean {
  return Math.abs(client - server) > ratio * server;
}

/**
 * HUD (`hud.points_total` at each batch end) and finish summary vs the
 * server's points from the same samples (§2.5: within 2 %, else HOLD).
 * `serverPointsAtBatchEnd[i]` is the running total at the end of batch i.
 */
export function pointsDivergenceRule(
  data: SlotData,
  serverPointsAtBatchEnd: number[],
  serverTotal: number,
  th: AntiCheatThresholds,
): Finding[] {
  const ratio = th.client_divergence.points_ratio;
  const findings: Finding[] = [];
  const badBatch = data.batches.findIndex(
    (b, i) =>
      b.hud !== null &&
      pointsDiverge(b.hud.points_total, serverPointsAtBatchEnd[i], ratio),
  );
  if (badBatch >= 0) {
    findings.push({
      rule: RuleId.HUD_DIVERGENCE,
      verdict: Verdict.HOLD,
      detail: `HUD ${data.batches[badBatch].hud!.points_total} vs server ${serverPointsAtBatchEnd[badBatch]} at batch ${badBatch}`,
    });
  }
  const summary = data.clientSummary?.drift_points;
  if (summary !== undefined && pointsDiverge(summary, serverTotal, ratio)) {
    findings.push({
      rule: RuleId.SUMMARY_DIVERGENCE,
      verdict: Verdict.HOLD,
      detail: `summary ${summary} vs server ${serverTotal}`,
    });
  }
  return findings;
}
