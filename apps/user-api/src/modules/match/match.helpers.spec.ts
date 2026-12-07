import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ELIMINATION_WINDOWS, MODE_DURATION_S } from './match.constants';
import { lowestFreeSlot, matchTick } from './match.service';
import { rankRefOf } from './match-roster.service';
import {
  TicketRequestDto,
  ticketRequestErrors,
} from './dto/ticket-request.dto';
import { FinishMatchDto } from './dto/finish-match.dto';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import type { MatchRow } from './repositories/match.repository';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const contract: { $defs: Record<string, any> } = JSON.parse(
  readFileSync(
    join(__dirname, '../../../contract/sultanx-match.v1.schema.json'),
    'utf8',
  ),
);

const base = {
  request_id: '7f1c2c5e-3c1a-4b7e-9a4f-2b9d8e6c1a00',
  mode: 'drift_duel',
  room_kind: 'auto',
  fusion_session: 'fs-1',
  play_session_id: '01JAB3P0000000000000000000',
  client_build: 120,
};

const dto = (over: Record<string, unknown>) =>
  plainToInstance(TicketRequestDto, { ...base, ...over });

describe('TicketRequestDto', () => {
  it('accepts the contract example and rejects bad fields', () => {
    expect(validateSync(dto({}))).toHaveLength(0);
    for (const bad of [
      { request_id: 'not-a-uuid' },
      { mode: 'royal_chase' },
      { room_kind: 'ranked' },
      { room_code: '0123' },
      { play_session_id: '01JAB3P000000000000000000I' },
      { car_instance_id: 'CAR-1' },
      { client_build: 0 },
    ]) {
      expect(validateSync(dto(bad)).length).toBeGreaterThan(0);
    }
  });

  it('applies the contract allOf rules', () => {
    expect(ticketRequestErrors(dto({}))).toEqual([]);
    expect(
      ticketRequestErrors(
        dto({ mode: 'training', room_kind: 'solo', fusion_session: undefined }),
      ),
    ).toEqual([]);
    expect(ticketRequestErrors(dto({ mode: 'training' }))).toHaveLength(1);
    expect(ticketRequestErrors(dto({ room_kind: 'solo' }))).toHaveLength(1);
    expect(
      ticketRequestErrors(dto({ fusion_session: undefined })),
    ).toHaveLength(1);
    expect(ticketRequestErrors(dto({ room_kind: 'custom' }))).toHaveLength(1);
    expect(
      ticketRequestErrors(dto({ room_kind: 'custom', room_code: '4821' })),
    ).toEqual([]);
  });

  it('has the same fields as the contract TicketRequest', () => {
    const def = contract.$defs.TicketRequest;
    const full = dto({ room_code: '4821', car_instance_id: 'CAR-001' });
    expect(Object.keys(full).sort()).toEqual(
      Object.keys(def.properties).sort(),
    );
  });
});

describe('FinishMatchDto', () => {
  it('only lets the client say finished or quit', () => {
    const body = (exit: string) =>
      plainToInstance(FinishMatchDto, {
        exit,
        last_seq: 23,
        client_summary: {
          drift_points: 8000,
          longest_drift_ms: 38000,
          peak_drift_speed_dkmh: 1580,
          best_single_drift: 3800,
        },
      });
    expect(validateSync(body('finished'))).toHaveLength(0);
    expect(validateSync(body('quit'))).toHaveLength(0);
    expect(validateSync(body('disconnected')).length).toBeGreaterThan(0);
    expect(validateSync(body('eliminated')).length).toBeGreaterThan(0);
  });
});

describe('match helpers', () => {
  const started = new Date('2026-10-19T10:00:00.000Z');
  const match = (durationS: number | null) =>
    ({ startedAt: started, durationS }) as MatchRow;

  it('matchTick counts 50 ms ticks from start, clamped to the match length', () => {
    const at = (ms: number) => new Date(started.getTime() + ms);
    expect(matchTick(match(120), at(-500))).toBe(0);
    expect(matchTick(match(120), at(49))).toBe(0);
    expect(matchTick(match(120), at(50))).toBe(1);
    expect(matchTick(match(120), at(60_000))).toBe(1200);
    expect(matchTick(match(120), at(500_000))).toBe(2400);
    expect(matchTick(match(null), at(500_000))).toBe(10_000);
  });

  it('lowestFreeSlot reuses the first gap', () => {
    expect(lowestFreeSlot([])).toBe(0);
    expect(lowestFreeSlot([0, 1])).toBe(2);
    expect(lowestFreeSlot([1, 2])).toBe(0);
    expect(lowestFreeSlot([0, 2])).toBe(1);
  });

  it('Elimination windows cut at 2:00, 3:00, 4:00, 5:00 (6,000 ticks)', () => {
    expect(ELIMINATION_WINDOWS.map((w) => [w.start_tick, w.end_tick])).toEqual([
      [0, 2400],
      [2400, 3600],
      [3600, 4800],
      [4800, 6000],
    ]);
    expect(MODE_DURATION_S.drift_duel! * 20).toBe(2400);
    expect(MODE_DURATION_S.elimination! * 20).toBe(6000);
  });

  it('rankRefOf maps rank numbers to contract names (sub-tier 0 → null)', () => {
    expect(rankRefOf(PlayerRankNo.SALIK, 0)).toEqual({
      rank: 'salik',
      sub_tier: null,
    });
    expect(rankRefOf(PlayerRankNo.FURSAN, 2)).toEqual({
      rank: 'fursan',
      sub_tier: 2,
    });
    expect(rankRefOf(PlayerRankNo.SULTAN_X, 0)).toEqual({
      rank: 'sultan_x',
      sub_tier: null,
    });
  });
});
