import { Injectable, Logger, Optional } from '@nestjs/common';
import { MatchService } from '@/modules/match/match.service';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import {
  assembleTimeline,
  scoreTimeline,
} from '@/modules/scoring/drift-scorer';
import { ScoringService } from '@/modules/scoring/scoring.service';
import type {
  ScoreResult,
  ScoringConstants,
  ScoringWindow,
  Timeline,
} from '@/modules/scoring/scoring.types';
import { TelemetryService } from '@/modules/telemetry/telemetry.service';
import { TestAccountLookup } from '@/modules/test-account/test-account.lookup';
import { AntiCheatFlagRepository } from './repositories/anti-cheat-flag.repository';
import {
  clientDivergenceRule,
  pointsDivergenceRule,
} from './rules/divergence.rules';
import { impliedContacts, observationRule } from './rules/cross-check.rules';
import { outlierRule, repeatOpponentRule } from './rules/history.rules';
import {
  ingestRule,
  physicsRules,
  timeDilationRule,
} from './rules/physics.rules';
import { thresholdsFor, type AntiCheatThresholds } from './rules/thresholds';
import { Finding, SlotData, Verdict, worst } from './rules/types';

export interface ParticipantValidation {
  slot: number;
  userId: string;
  ticketId: string;
  verdict: Verdict;
  /** Rule ids (internal; AC-R12). */
  reasons: string[];
  findings: Finding[];
  /** Canonical score: implied collisions and contacts applied (feeds T22). */
  score: ScoreResult;
  /** Score of the samples as sent (what the client HUD should show). */
  rawScore: ScoreResult;
  impliedCollisionTicks: number[];
}

export interface MatchValidation {
  matchId: string;
  physics_v: number;
  /** A cross-check mismatch holds every participant (A-8). */
  matchHeld: boolean;
  participants: ParticipantValidation[];
}

/**
 * Anti-cheat validation (P1 T15, AC-R1–R14, H-D1). Loads every
 * participant's telemetry, runs the §2.5 rules, injects implied collisions
 * and car contacts before scoring, and returns one verdict per participant
 * (`none | review | hold | void`). Flags are stored for the admin review
 * queue; held/voided evidence is kept past the telemetry TTL.
 */
@Injectable()
export class AntiCheatValidationService {
  private readonly logger = new Logger(AntiCheatValidationService.name);

  constructor(
    private readonly matches: MatchService,
    private readonly telemetry: TelemetryService,
    private readonly scoring: ScoringService,
    private readonly flags: AntiCheatFlagRepository,
    /** M26d: QA test accounts' cases are logged and auto-closed. */
    @Optional() private readonly testAccounts?: TestAccountLookup,
  ) {}

  /**
   * `onlyTickets` (G04): validates just those participants of a live Drift
   * Club room (a Captain who left). Rules that compare players against each
   * other (car contacts, observations) need the whole room and are skipped.
   */
  async validateMatch(
    matchId: string,
    onlyTickets?: readonly string[],
  ): Promise<MatchValidation> {
    const match = await this.matches.requireMatch(matchId);
    const th = thresholdsFor(match.config.physics_v);
    const constants = this.scoring.constantsFor(match.config.scoring_v);
    const partial = onlyTickets !== undefined;
    const slots = (await this.loadSlots(match)).filter(
      (s) => !partial || onlyTickets.includes(s.ticketId),
    );

    const findings = new Map<number, Finding[]>(slots.map((s) => [s.slot, []]));
    const fl = new Map<number, number[]>();
    const implied = new Map<number, number[]>();
    for (const data of slots) {
      const physics = physicsRules(data, th);
      fl.set(data.slot, physics.fl);
      implied.set(data.slot, physics.impliedCollisionTicks);
      findings
        .get(data.slot)!
        .push(
          ...physics.findings,
          ...timeDilationRule(data, match.startedAt, th),
          ...ingestRule(data.ingestFlags),
          ...clientDivergenceRule(data, th),
        );
    }
    if (!partial) impliedContacts(slots, fl, th);
    const crossCheck = partial
      ? new Map<number, Finding[]>()
      : observationRule(slots, th);
    for (const [slot, list] of crossCheck) findings.get(slot)?.push(...list);
    const matchHeld = crossCheck.size > 0;

    const participants: ParticipantValidation[] = [];
    for (const data of slots) {
      const list = findings.get(data.slot)!;
      const raw = scoreRaw(data, constants, match.windows);
      list.push(
        ...pointsDivergenceRule(
          data,
          raw.atBatchEnd,
          raw.score.stats.drift_points,
          th,
        ),
      );
      const score = scoreTimeline(
        withFlags(data.timeline, fl.get(data.slot)!),
        constants,
        match.windows,
      );
      list.push(...(await this.historyFindings(match, data, slots, score, th)));

      let verdict = list.reduce((v, f) => worst(v, f.verdict), Verdict.NONE);
      if (matchHeld) verdict = worst(verdict, Verdict.HOLD);
      participants.push({
        slot: data.slot,
        userId: data.userId,
        ticketId: data.ticketId,
        verdict,
        reasons: [...new Set(list.map((f) => f.rule))],
        findings: list,
        score,
        rawScore: raw.score,
        impliedCollisionTicks: implied.get(data.slot)!,
      });
    }

    // M26d (Customer Support #21): a QA test account's case is logged and
    // auto-closed; settlement sees `none`, so it is never held or voided.
    const autoClosed = new Map<number, Verdict>();
    const testIds =
      (await this.testAccounts?.testIdsIn(participants.map((p) => p.userId))) ??
      new Set<string>();
    for (const p of participants) {
      if (!testIds.has(p.userId) || p.verdict === Verdict.NONE) continue;
      autoClosed.set(p.slot, p.verdict);
      p.verdict = Verdict.NONE;
    }

    await this.persist(match, participants, th, autoClosed);
    return {
      matchId: String(match._id),
      physics_v: th.v,
      matchHeld,
      participants,
    };
  }

  private async loadSlots(match: MatchRow): Promise<SlotData[]> {
    return Promise.all(
      this.matches.participants(match).map(async (p) => {
        const rows = await this.telemetry.loadBatches(match._id, p.slot);
        return {
          slot: p.slot,
          userId: p.userId,
          ticketId: p.ticketId,
          timeline: assembleTimeline(
            rows.map((r) => ({
              tick_start: r.tickStart,
              tick_count: r.tickCount,
              samples: r.samples,
            })),
          ),
          batches: rows.map((r) => ({
            tickStart: r.tickStart,
            tickCount: r.tickCount,
            receivedAt: r.receivedAt,
            hud: r.hud,
            observed: r.observed ?? [],
          })),
          ingestFlags: p.ingestFlags.map((f) => f.reason),
          clientSummary: p.clientSummary,
        };
      }),
    );
  }

  /** Outlier vs own history and repeat opponents (progression matches only). */
  private async historyFindings(
    match: MatchRow,
    data: SlotData,
    slots: SlotData[],
    score: ScoreResult,
    th: AntiCheatThresholds,
  ): Promise<Finding[]> {
    if (!match.progression) return [];
    const history = await this.matches.recentValidatedPoints(
      data.userId,
      match.mode,
      match,
      th.outlier_history,
    );
    const out = outlierRule(score.stats.drift_points, history, th);
    if (match.dayKey) {
      const opponents = [
        ...new Set(slots.map((s) => s.userId).filter((u) => u !== data.userId)),
      ];
      const counts = await Promise.all(
        opponents.map(async (opponent) => ({
          opponent,
          matches: await this.matches.countSharedOnDay(
            data.userId,
            opponent,
            match.dayKey!,
          ),
        })),
      );
      out.push(...repeatOpponentRule(counts, th));
    }
    return out;
  }

  private async persist(
    match: MatchRow,
    participants: ParticipantValidation[],
    th: AntiCheatThresholds,
    autoClosed: ReadonlyMap<number, Verdict> = new Map(),
  ): Promise<void> {
    for (const p of participants) {
      await this.matches.recordValidation(match, p.ticketId, {
        level: p.verdict,
        reasons: p.reasons,
        drift_points: p.score.stats.drift_points,
      });
      const testVerdict = autoClosed.get(p.slot);
      if (testVerdict !== undefined) {
        this.logger.log(
          `ANTI_CHEAT_TEST_ACCOUNT ${testVerdict} auto-closed match=${String(match._id)} slot=${p.slot}`,
        );
        await this.flags.upsert(
          {
            matchId: match._id,
            userId: p.userId,
            slot: p.slot,
            mode: match.mode,
            level: testVerdict,
            reasons: p.reasons,
            findings: p.findings,
            physicsV: th.v,
          },
          'test_account',
        );
        continue;
      }
      if (p.verdict === Verdict.NONE) {
        await this.flags.closeOpen(match._id, p.slot);
        continue;
      }
      this.logger.warn(
        `ANTI_CHEAT ${p.verdict} match=${String(match._id)} slot=${p.slot} reasons=${p.reasons.join(',')}`,
      );
      await this.flags.upsert({
        matchId: match._id,
        userId: p.userId,
        slot: p.slot,
        mode: match.mode,
        level: p.verdict,
        reasons: p.reasons,
        findings: p.findings,
        physicsV: th.v,
      });
    }
    if (
      participants.some(
        (p) => p.verdict === Verdict.HOLD || p.verdict === Verdict.VOID,
      )
    ) {
      await this.telemetry.retain(match._id);
    }
  }
}

function withFlags(t: Timeline, fl: number[]): Timeline {
  return { tick_start: t.tick_start, samples: { ...t.samples, fl } };
}

/** Score of the samples as sent, plus the HUD running total at each batch end. */
function scoreRaw(
  data: SlotData,
  constants: ScoringConstants,
  windows: ScoringWindow[],
): { score: ScoreResult; atBatchEnd: number[] } {
  const perBatch = scoreTimeline(
    data.timeline,
    constants,
    data.batches.map((b, i) => ({
      window: i,
      start_tick: b.tickStart,
      end_tick: b.tickStart + b.tickCount,
    })),
  );
  let q = 0;
  const atBatchEnd = perBatch.windows.map((w) => {
    q += w.points_q;
    return Math.floor(q / 4);
  });
  return {
    score: scoreTimeline(data.timeline, constants, windows),
    atBatchEnd,
  };
}
