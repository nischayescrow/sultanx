import { GoneException } from '@nestjs/common';
import { Types } from 'mongoose';
import { MatchService, rejoinView } from './match.service';
import type { MatchRow } from './repositories/match.repository';
import { MatchStatus, ParticipantExit } from './types/match.types';
import type { TicketClaims } from './types/match.types';
import { TelemetryService } from '@/modules/telemetry/telemetry.service';

/**
 * BF22 · Rejoin a race within 90 s (Rank #4, Formulas #15, Game Modes #18).
 * The window runs from the Captain's last sign of life (telemetry ack,
 * start, rejoin): under 90 s the same ticket comes back with the race to
 * return to; at 90 s it is closed and the Captain is marked disconnected
 * (−20 RXP at settle; Elimination places them at that moment, #21).
 */
const T0 = new Date('2026-11-27T10:00:00.000Z');
const SEC = 1000;

function makeMatch(over: Partial<MatchRow> = {}): MatchRow {
  const userA = new Types.ObjectId();
  return {
    _id: new Types.ObjectId(),
    mode: 'drift_duel',
    roomKind: 'auto',
    fusionSession: 'fs-bf22',
    status: MatchStatus.LIVE,
    startedAt: T0,
    endsAt: new Date(T0.getTime() + 120 * SEC),
    deadlineAt: new Date(T0.getTime() + 180 * SEC),
    durationS: 120,
    cuts: [],
    participants: [
      {
        slot: 0,
        userId: userA,
        ticketId: 'tk-a',
        ticket: 'ticket-a',
        claims: { slot: 0 },
        joinTick: 0,
        exit: null,
        exitAt: null,
        lastSeenAt: new Date(T0.getTime() + 10 * SEC),
        rejoins: [],
      },
    ],
    ...over,
  } as unknown as MatchRow;
}

function claimsOf(match: MatchRow): TicketClaims {
  const p = match.participants[0];
  return {
    ticket_id: p.ticketId,
    match_id: String(match._id),
    user_id: String(p.userId),
    slot: p.slot,
  } as TicketClaims;
}

function service(match: MatchRow, now: { value: Date }) {
  const repo = {
    findById: jest.fn(() => Promise.resolve(match)),
    setExitIfActive: jest.fn(() => Promise.resolve(true)),
    pushRejoin: jest.fn(() => Promise.resolve()),
  };
  const tickets = { telemetryKey: (id: string) => `key-${id}` };
  const clock = { now: () => now.value };
  const none = {} as never;
  const playSessions = { touch: jest.fn(() => Promise.resolve(true)) };
  const svc = new MatchService(
    repo as never,
    tickets as never,
    none,
    none,
    playSessions as never,
    none,
    none,
    clock as never,
    none,
  );
  return { svc, repo };
}

describe('BF22 rejoin window (MatchService.rejoin)', () => {
  it('< 90 s after the last sign of life: same ticket, resume tick and the race to return to', async () => {
    const match = makeMatch();
    const now = { value: new Date(T0.getTime() + 10 * SEC + 90 * SEC - 1) };
    const { svc, repo } = service(match, now);
    const res = await svc.rejoin(claimsOf(match));
    expect(res).toMatchObject({
      ticket: 'ticket-a',
      telemetry_key: 'key-tk-a',
      status: MatchStatus.LIVE,
      resume_tick: Math.floor((100 * SEC - 1) / 50),
      server_time: now.value.getTime(),
      fusion_session: 'fs-bf22',
      started_at: T0.getTime(),
      ends_at: T0.getTime() + 120 * SEC,
      cuts: [],
    });
    expect(repo.pushRejoin).toHaveBeenCalledWith(match._id, 'tk-a', {
      at: now.value,
      tick: res.resume_tick,
    });
    expect(repo.setExitIfActive).not.toHaveBeenCalled();
  });

  it('at exactly 90 s: 410 REJOIN_WINDOW_CLOSED and the Captain is marked disconnected', async () => {
    const match = makeMatch();
    const now = { value: new Date(T0.getTime() + 10 * SEC + 90 * SEC) };
    const { svc, repo } = service(match, now);
    await expect(svc.rejoin(claimsOf(match))).rejects.toMatchObject({
      response: { code: 'REJOIN_WINDOW_CLOSED', statusCode: 410 },
    });
    expect(repo.setExitIfActive).toHaveBeenCalledWith(
      match._id,
      'tk-a',
      ParticipantExit.DISCONNECTED,
      now.value,
    );
    expect(repo.pushRejoin).not.toHaveBeenCalled();
  });

  it('the window counts from the start when the Captain was last seen before it', async () => {
    const match = makeMatch();
    match.participants[0].lastSeenAt = new Date(T0.getTime() - 30 * SEC);
    const now = { value: new Date(T0.getTime() + 89 * SEC) };
    const { svc } = service(match, now);
    await expect(svc.rejoin(claimsOf(match))).resolves.toMatchObject({
      resume_tick: 89 * 20,
    });
  });

  it('a Captain who already left (quit, or disconnected after 90 s) cannot rejoin', async () => {
    const match = makeMatch();
    match.participants[0].exit = ParticipantExit.DISCONNECTED;
    const now = { value: new Date(T0.getTime() + 20 * SEC) };
    const { svc } = service(match, now);
    await expect(svc.rejoin(claimsOf(match))).rejects.toBeInstanceOf(
      GoneException,
    );
  });

  it('an ended match (past the deadline) cannot be rejoined', async () => {
    const match = makeMatch();
    const now = { value: new Date(T0.getTime() + 180 * SEC) };
    const { svc } = service(match, now);
    await expect(svc.rejoin(claimsOf(match))).rejects.toMatchObject({
      response: { code: 'MATCH_ENDED' },
    });
  });

  it('Elimination: the cuts decided while away come back in window order (a Captain cut in the 90 s learns it)', () => {
    const decided = (window: number, cut: number[], position: number) => ({
      window,
      end_tick: (60 + window * 60) * 20,
      cut,
      position,
      draw: false,
      match_over: false,
      decided_at: T0,
    });
    const match = makeMatch({
      mode: 'elimination',
      cuts: [decided(2, [0], 4), decided(1, [3], 5)],
    } as Partial<MatchRow>);
    expect(rejoinView(match).cuts).toEqual([
      {
        window: 1,
        end_tick: 2400,
        cut: [3],
        position: 5,
        draw: false,
        match_over: false,
      },
      {
        window: 2,
        end_tick: 3600,
        cut: [0],
        position: 4,
        draw: false,
        match_over: false,
      },
    ]);
  });

  it('BF49 TC-618 (Drift Club #65): back in time with more than 5 min left: the same room; 5 min or less: 409 CLUB_ROOM_ENDING', async () => {
    const club = (leftS: number) =>
      makeMatch({
        mode: 'drift_club',
        durationS: null,
        endsAt: null,
        deadlineAt: null,
        club: { ends_at: new Date(T0.getTime() + (30 + leftS) * SEC) },
      } as unknown as Partial<MatchRow>);
    const now = { value: new Date(T0.getTime() + 30 * SEC) };
    const open = club(5 * 60 + 1);
    await expect(
      service(open, now).svc.rejoin(claimsOf(open)),
    ).resolves.toMatchObject({
      status: MatchStatus.LIVE,
      resume_tick: 30 * 20,
    });
    const ending = club(5 * 60);
    const { svc, repo } = service(ending, now);
    await expect(svc.rejoin(claimsOf(ending))).rejects.toMatchObject({
      response: { code: 'CLUB_ROOM_ENDING', statusCode: 409 },
    });
    expect(repo.pushRejoin).not.toHaveBeenCalled();
  });

  it('an open match (before the start) answers at tick 0 with no clock yet', async () => {
    const match = makeMatch({
      status: MatchStatus.OPEN,
      startedAt: null,
      endsAt: null,
    } as Partial<MatchRow>);
    const now = { value: new Date(T0.getTime()) };
    const { svc } = service(match, now);
    await expect(svc.rejoin(claimsOf(match))).resolves.toMatchObject({
      status: MatchStatus.OPEN,
      resume_tick: 0,
      started_at: null,
      ends_at: null,
    });
  });
});

describe('BF22 Drift Duel: the opponent wins when the rival is not back in 90 s (MatchService.finish)', () => {
  /** A live Duel: A (slot 0) last seen at +100 s, B (slot 1) last seen at `bSeenS`. */
  function duel(bSeenS: number, over: Partial<MatchRow> = {}) {
    const match = makeMatch(over);
    match.participants[0].lastSeenAt = new Date(T0.getTime() + 100 * SEC);
    match.participants.push({
      ...match.participants[0],
      slot: 1,
      userId: new Types.ObjectId(),
      ticketId: 'tk-b',
      ticket: 'ticket-b',
      lastSeenAt: new Date(T0.getTime() + bSeenS * SEC),
    } as (typeof match.participants)[number]);
    (match as unknown as { rev: number }).rev = 7;
    return match;
  }

  function finishing(match: MatchRow, nowS: number) {
    const now = { value: new Date(T0.getTime() + nowS * SEC) };
    const { svc, repo } = service(match, now);
    const cas = jest.fn(
      (_id: unknown, _rev: number, update: { $set: Record<string, unknown> }) =>
        Promise.resolve({
          ...match,
          status: (update.$set.status as MatchStatus) ?? match.status,
        }),
    );
    (repo as unknown as { casUpdate: typeof cas }).casUpdate = cas;
    const schedule = jest.fn().mockResolvedValue(undefined);
    (svc as unknown as { deadlines: unknown }).deadlines = { schedule };
    const body = {
      exit: 'finished',
      last_seq: 19,
      client_summary: {
        drift_points: 0,
        longest_drift_ms: 0,
        peak_drift_speed_dkmh: 0,
        best_single_drift: 0,
      },
    };
    return {
      run: () => svc.finish(claimsOf(match), body as never),
      cas,
      schedule,
      now,
    };
  }

  it('B dropped at 10 s and is not back at 100 s: A finishing early wins (finished, not quit), B is disconnected, the match ends', async () => {
    const match = duel(10);
    const { run, cas, now } = finishing(match, 100);
    await expect(run()).resolves.toMatchObject({ exit: 'finished' });
    const [, rev, update, filters] = cas.mock.calls[0] as unknown as [
      unknown,
      number,
      { $set: Record<string, unknown>; $unset?: Record<string, unknown> },
      Record<string, unknown>[],
    ];
    expect(rev).toBe(7);
    expect(update.$set).toMatchObject({
      'participants.$[p].exit': ParticipantExit.FINISHED,
      'participants.$[l].exit': ParticipantExit.DISCONNECTED,
      'participants.$[l].exitAt': now.value,
      status: MatchStatus.ENDED,
      endedAt: now.value,
    });
    expect(update.$unset).toEqual({ fusionKey: 1 });
    expect(filters).toEqual([
      { 'p.ticketId': 'tk-a' },
      { 'l.ticketId': { $in: ['tk-b'] } },
    ]);
  });

  it('BF49 TC-830: B dropped at 60 s, still inside the 90 s at 75 s: A finishing early is not a quit; B is disconnected now and the match ends', async () => {
    const match = duel(60);
    const { run, cas, now } = finishing(match, 75);
    await expect(run()).resolves.toMatchObject({ exit: 'finished' });
    const [, , update, filters] = cas.mock.calls[0] as unknown as [
      unknown,
      number,
      { $set: Record<string, unknown> },
      Record<string, unknown>[],
    ];
    expect(update.$set).toMatchObject({
      'participants.$[p].exit': ParticipantExit.FINISHED,
      'participants.$[l].exit': ParticipantExit.DISCONNECTED,
      'participants.$[l].exitAt': now.value,
      status: MatchStatus.ENDED,
      endedAt: now.value,
    });
    expect(filters).toEqual([
      { 'p.ticketId': 'tk-a' },
      { 'l.ticketId': { $in: ['tk-b'] } },
    ]);
  });

  it('B still racing (seen 5 s ago): an early finish is a quit and B stays in', async () => {
    const match = duel(95);
    const { run, cas } = finishing(match, 100);
    await expect(run()).resolves.toMatchObject({ exit: 'quit' });
    const [, , update, filters] = cas.mock.calls[0] as unknown as [
      unknown,
      number,
      { $set: Record<string, unknown> },
      Record<string, unknown>[],
    ];
    expect(update.$set['participants.$[l].exit']).toBeUndefined();
    expect(update.$set.status).toBeUndefined();
    expect(filters).toEqual([{ 'p.ticketId': 'tk-a' }]);
  });

  it('exactly RIVAL_SILENT_MS (12 s) of silence counts as dropped; 90 s as not back', async () => {
    const silent = duel(88);
    await expect(finishing(silent, 100).run()).resolves.toMatchObject({
      exit: 'finished',
    });
    const live = duel(88);
    await expect(
      finishing(live, 100 - 0.001).run(),
    ).resolves.toMatchObject({ exit: 'quit' });
    const lapsed = duel(10);
    await expect(finishing(lapsed, 100).run()).resolves.toMatchObject({
      exit: 'finished',
    });
  });

  describe('BF70: a Duel rival already silent at the race end holds the match 10 s, not 60 s', () => {
    type Cas = [
      unknown,
      number,
      { $set: Record<string, unknown> },
      Record<string, unknown>[],
    ];
    const setOf = (cas: jest.Mock) =>
      (cas.mock.calls[0] as unknown as Cas)[2].$set;

    it('silent 12 s or more: the deadline moves to 10 s from now and its job is scheduled', async () => {
      const match = duel(100);
      const { run, cas, schedule } = finishing(match, 121);
      await expect(run()).resolves.toMatchObject({ exit: 'finished' });
      const at = new Date(T0.getTime() + 131 * SEC);
      expect(setOf(cas).deadlineAt).toEqual(at);
      expect(setOf(cas).status).toBeUndefined(); // the rival may still finish
      expect(schedule).toHaveBeenCalledWith(String(match._id), at, 'silent');
    });

    it('a rival still sending (seen 5 s ago) keeps the full deadline', async () => {
      const { run, cas, schedule } = finishing(duel(116), 121);
      await run();
      expect(setOf(cas).deadlineAt).toBeUndefined();
      expect(schedule).not.toHaveBeenCalled();
    });

    it('never moves the deadline later', async () => {
      const { run, cas, schedule } = finishing(duel(100), 175);
      await run();
      expect(setOf(cas).deadlineAt).toBeUndefined();
      expect(schedule).not.toHaveBeenCalled();
    });

    it('Elimination keeps its deadline: a Captain who was cut sends nothing either', async () => {
      const match = duel(10, {
        mode: 'elimination',
        durationS: 300,
        endsAt: new Date(T0.getTime() + 300 * SEC),
        deadlineAt: new Date(T0.getTime() + 360 * SEC),
      } as Partial<MatchRow>);
      const { run, cas, schedule } = finishing(match, 301);
      await run();
      expect(setOf(cas).deadlineAt).toBeUndefined();
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  it('a finish at the end (119 s) is never a quit: a silent rival is left to its own finish or the deadline', async () => {
    const match = duel(10);
    const { run, cas } = finishing(match, 119);
    await expect(run()).resolves.toMatchObject({ exit: 'finished' });
    const [, , update, filters] = cas.mock.calls[0] as unknown as [
      unknown,
      number,
      { $set: Record<string, unknown> },
      Record<string, unknown>[],
    ];
    expect(update.$set['participants.$[l].exit']).toBeUndefined();
    expect(update.$set.status).toBeUndefined();
    expect(filters).toEqual([{ 'p.ticketId': 'tk-a' }]);
  });

  it('Elimination is left alone: a Captain cut earlier and spectating (no telemetry) is not marked', async () => {
    const match = duel(10, {
      mode: 'elimination',
      durationS: 300,
      endsAt: new Date(T0.getTime() + 300 * SEC),
    } as Partial<MatchRow>);
    const { run, cas } = finishing(match, 299);
    await run();
    const [, , update, filters] = cas.mock.calls[0] as unknown as [
      unknown,
      number,
      { $set: Record<string, unknown> },
      Record<string, unknown>[],
    ];
    expect(update.$set['participants.$[l].exit']).toBeUndefined();
    expect(filters).toEqual([{ 'p.ticketId': 'tk-a' }]);
  });

  it('open-ended rooms (Drift Club) are left alone: no lapsed rival is marked', async () => {
    const match = duel(10, {
      mode: 'drift_club',
      durationS: null,
      endsAt: null,
    } as Partial<MatchRow>);
    const { run, cas } = finishing(match, 100);
    await run();
    const [, , , filters] = cas.mock.calls[0] as unknown as [
      unknown,
      number,
      unknown,
      Record<string, unknown>[],
    ];
    expect(filters).toEqual([{ 'p.ticketId': 'tk-a' }]);
  });
});

describe('BF22 telemetry head (TelemetryService.head)', () => {
  function telemetry(
    match: MatchRow,
    last: Record<string, unknown> | null,
    now: Date,
  ) {
    const { svc } = service(match, { value: now });
    const repo = { findLast: jest.fn(() => Promise.resolve(last)) };
    const t = new TelemetryService(
      repo as never,
      svc,
      {} as never,
      { now: () => now } as never,
    );
    return { t, repo };
  }

  it('after accepted batches: next seq, the last hash, the tick after it and its HUD total', async () => {
    const match = makeMatch();
    const now = new Date(T0.getTime() + 40 * SEC);
    const { t, repo } = telemetry(
      match,
      {
        seq: 4,
        hash: 'h4',
        tickStart: 400,
        tickCount: 100,
        hud: { points_total: 1234 },
      },
      now,
    );
    await expect(t.head(claimsOf(match))).resolves.toEqual({
      next_seq: 5,
      prev_hash: 'h4',
      next_tick: 500,
      points_total: 1234,
      server_time: now.getTime(),
    });
    expect(repo.findLast).toHaveBeenCalledWith(match._id, 0);
  });

  it('before the first batch: seq 0, no hash, the join tick, total 0', async () => {
    const match = makeMatch();
    match.participants[0].joinTick = 0;
    const now = new Date(T0.getTime() + 2 * SEC);
    const { t } = telemetry(match, null, now);
    await expect(t.head(claimsOf(match))).resolves.toEqual({
      next_seq: 0,
      prev_hash: null,
      next_tick: 0,
      points_total: 0,
      server_time: now.getTime(),
    });
  });

  it('a batch sent without a HUD total continues from 0', async () => {
    const match = makeMatch();
    const now = new Date(T0.getTime() + 8 * SEC);
    const { t } = telemetry(
      match,
      { seq: 0, hash: 'h0', tickStart: 0, tickCount: 100, hud: null },
      now,
    );
    await expect(t.head(claimsOf(match))).resolves.toMatchObject({
      next_seq: 1,
      points_total: 0,
    });
  });
});
