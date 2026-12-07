/**
 * rankPopUp on PATCH /match-player-data/update — full ladder + negative cases.
 *
 * Run: npm run test:e2e:rank-popup
 */
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';
import { RankSubTier } from '../src/modules/player-rank-state/schemas/player-rank-state.schema';
import { PlayerRankStateService } from '../src/modules/player-rank-state/player-rank-state.service';
import {
  DoNotFinishReason,
  RoomType,
} from '../src/modules/match-player-data/schemas/match-players-data.schema';
import { RankedMode } from '../src/modules/rank-config/types/rank-xp.types';
import { RankConfigService } from '../src/modules/rank-config/rank-config.service';

function mongoIdFromToken(accessToken: string): string {
  const payload = JSON.parse(
    Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'),
  );
  return String(payload.user_id);
}

const WIN_SETTLE = {
  position: 1,
  finish_time: 90,
  dnf_reason: DoNotFinishReason.NONE,
  drift_score: 5000,
  peak_drift_speed: 160,
  longest_drift_time: 20,
  highest_single_drift_score: 8000,
};

const QUIT_SETTLE = {
  position: 2,
  dnf_reason: DoNotFinishReason.QUIT,
  drift_score: 100,
  peak_drift_speed: 80,
  longest_drift_time: 3,
};

type RankPopUp = {
  current_rank: number;
  rank_name: string;
  assetType: string;
  assetId: number;
  assetName: string;
};

function assertRankPopUpShape(popup: RankPopUp, expectedRank: PlayerRankNo) {
  expect(popup.current_rank).toBe(expectedRank);
  expect(typeof popup.rank_name).toBe('string');
  expect(popup.rank_name.length).toBeGreaterThan(0);
  expect(typeof popup.assetType).toBe('string');
  expect(typeof popup.assetId).toBe('number');
  expect(typeof popup.assetName).toBe('string');
  expect(popup.assetName.length).toBeGreaterThan(0);
  expect(popup).not.toHaveProperty('previous_rank');
  expect(popup).not.toHaveProperty('amt_text');
}

async function resolveModeId(
  h: E2eHarness,
  identity: string,
): Promise<string | undefined> {
  const doc = await h.connection
    .collection('gameModes')
    .findOne({ identity }, { projection: { _id: 1 } });
  return doc?._id ? String(doc._id) : undefined;
}

async function seedRankState(
  h: E2eHarness,
  session: GuestSession,
  patch: {
    rank: PlayerRankNo;
    subTier: RankSubTier;
    rankXp: number;
    peakRankThisSeason: PlayerRankNo;
    demotionShieldActive?: boolean;
  },
) {
  const userId = mongoIdFromToken(session.accessToken);
  const stateSvc = h.app.get(PlayerRankStateService);
  await stateSvc.updateState(userId, {
    rank: patch.rank,
    subTier: patch.subTier,
    rankXp: patch.rankXp,
    peakRankThisSeason: patch.peakRankThisSeason,
    demotionShieldActive: patch.demotionShieldActive ?? false,
  });
}

async function createAndSettle(
  h: E2eHarness,
  session: GuestSession,
  gameModeId: string,
  payload: Record<string, unknown>,
  roomType: RoomType = RoomType.ONLINE_ROOM,
) {
  const roomId = h.cleanup.makeRoomId(
    `rank-popup-${Math.random().toString(36).slice(2, 10)}`,
  );
  const create = await request(h.server)
    .post('/match-history/create')
    .set(h.authHeader(session.accessToken))
    .send({
      room_id: roomId,
      game_mode: gameModeId,
      started_at: new Date().toISOString(),
      room_type: roomType,
      isPrivateRoom: false,
    });

  expect([200, 201]).toContain(create.status);
  const matchId = create.body?.match_id
    ? String(create.body.match_id)
    : undefined;
  expect(matchId).toBeDefined();
  if (matchId) h.cleanup.trackMatch(matchId);

  const settle = await request(h.server)
    .patch('/match-player-data/update')
    .set(h.authHeader(session.accessToken))
    .send({
      match_id: matchId,
      players: [
        {
          player_name: 'You',
          playerId: session.userId,
          drift_score: payload.drift_score,
          peak_drift_speed: payload.peak_drift_speed,
          longest_drift_time: payload.longest_drift_time,
          equipped_avatar: 0,
          equipped_avatarFrame: 0,
        },
      ],
      ...payload,
    });

  return { matchId, create, settle };
}

/** RankXP one short of filling the current bar for `rank` (active rank config). */
async function oneBelowBar(
  h: E2eHarness,
  rank: PlayerRankNo,
): Promise<number> {
  return (await h.app.get(RankConfigService).getXpPerSubTier(rank)) - 1;
}

describe('SavePlayerMatchData rankPopUp (e2e)', () => {
  let h: E2eHarness;
  let driftDualModeId: string | undefined;
  let freeToPlayModeId: string | undefined;
  let rankCatalogByNo: Map<
    number,
    { displayName?: { en?: string }; rewardId?: unknown }
  >;

  beforeAll(async () => {
    h = await createE2eHarness();

    driftDualModeId = await resolveModeId(h, RankedMode.DRIFT_DUEL);
    freeToPlayModeId = await resolveModeId(h, 'FreeToPlay');

    const catalogs = await h.connection
      .collection('player-rank')
      .find({ rewardId: { $exists: true, $ne: null } })
      .toArray();
    rankCatalogByNo = new Map(
      catalogs.map((c) => [Number(c.rank), c as { displayName?: { en?: string }; rewardId?: unknown }]),
    );
  }, 120000);

  afterAll(async () => {
    await closeHarness(h);
  }, 120000);

  it('runs on the 2026-10-21 rank config (M03 migration applied)', async () => {
    // The bars below come from the active config; an admin test value such
    // as winBaseXp 350 makes one win cross several sub-tiers.
    const config = await h.app.get(RankConfigService).getActive();
    const ladder = [...config.ladder].sort((a, b) => b.rank - a.rank);
    expect(ladder.map((t) => t.xpPerSubTier)).toEqual([
      200, 500, 750, 1000, 2000, 5000,
    ]);
    expect(config.driftDuel.winBaseXp).toBe(25);
  });

  describe('full rank promote → rankPopUp present', () => {
    const promotions: Array<{
      label: string;
      toRank: PlayerRankNo;
      seed: {
        rank: PlayerRankNo;
        subTier: RankSubTier;
        peakRankThisSeason: PlayerRankNo;
      };
    }> = [
      {
        label: 'Salik → Saqr',
        toRank: PlayerRankNo.SAQR,
        seed: {
          rank: PlayerRankNo.SALIK,
          subTier: RankSubTier.NONE,
          peakRankThisSeason: PlayerRankNo.SALIK,
        },
      },
      {
        label: 'Saqr III → Fursan',
        toRank: PlayerRankNo.FURSAN,
        seed: {
          rank: PlayerRankNo.SAQR,
          subTier: RankSubTier.III,
          peakRankThisSeason: PlayerRankNo.SAQR,
        },
      },
      {
        label: 'Fursan III → Ameer',
        toRank: PlayerRankNo.AMEER,
        seed: {
          rank: PlayerRankNo.FURSAN,
          subTier: RankSubTier.III,
          peakRankThisSeason: PlayerRankNo.FURSAN,
        },
      },
      {
        label: 'Ameer III → Malik',
        toRank: PlayerRankNo.MALIK,
        seed: {
          rank: PlayerRankNo.AMEER,
          subTier: RankSubTier.III,
          peakRankThisSeason: PlayerRankNo.AMEER,
        },
      },
      {
        label: 'Malik III → Sultan X',
        toRank: PlayerRankNo.SULTAN_X,
        seed: {
          rank: PlayerRankNo.MALIK,
          subTier: RankSubTier.III,
          peakRankThisSeason: PlayerRankNo.MALIK,
        },
      },
    ];

    it.each(promotions)(
      '$label returns rankPopUp on DriftDual settle',
      async ({ label, toRank, seed }) => {
        if (!driftDualModeId) {
          console.warn('[rank-popup e2e] DriftDual mode missing — skipped');
          return;
        }
        if (!rankCatalogByNo.has(toRank)) {
          console.warn(
            `[rank-popup e2e] player-rank catalog missing for ${label} — skipped`,
          );
          return;
        }

        const session = await h.auth(`rank-popup-${label.replace(/\s+/g, '-')}`);
        await seedRankState(h, session, {
          ...seed,
          rankXp: await oneBelowBar(h, seed.rank),
        });

        const { settle } = await createAndSettle(
          h,
          session,
          driftDualModeId,
          WIN_SETTLE,
        );

        expect(settle.status).toBe(200);
        expect(settle.body?.message).toBe('Match settled successfully');

        const popup = settle.body?.rankPopUp as RankPopUp | undefined;
        expect(popup).toBeDefined();
        assertRankPopUpShape(popup!, toRank);

        const catalog = rankCatalogByNo.get(toRank);
        if (catalog?.displayName?.en) {
          expect(popup!.rank_name.toLowerCase()).toContain(
            String(catalog.displayName.en).toLowerCase().slice(0, 3),
          );
        }
      },
    );
  });

  describe('edge cases → rankPopUp must be absent', () => {
    it('FreeToPlay settle omits rankPopUp', async () => {
      if (!freeToPlayModeId) return;

      const session = await h.auth('rank-popup-ftp');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: await oneBelowBar(h, PlayerRankNo.SALIK),
        peakRankThisSeason: PlayerRankNo.SALIK,
      });

      const { settle } = await createAndSettle(
        h,
        session,
        freeToPlayModeId,
        WIN_SETTLE,
      );

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();
    });

    it('DriftDual Training room omits rankPopUp', async () => {
      if (!driftDualModeId) return;

      const session = await h.auth('rank-popup-training');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: await oneBelowBar(h, PlayerRankNo.SALIK),
        peakRankThisSeason: PlayerRankNo.SALIK,
      });

      const { settle } = await createAndSettle(
        h,
        session,
        driftDualModeId,
        WIN_SETTLE,
        RoomType.TRAINING,
      );

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();
    });

    it('sub-tier promote only (Saqr I → II) omits rankPopUp', async () => {
      if (!driftDualModeId) return;

      const session = await h.auth('rank-popup-subtier');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        rankXp: await oneBelowBar(h, PlayerRankNo.SAQR),
        peakRankThisSeason: PlayerRankNo.SAQR,
      });

      const { settle } = await createAndSettle(
        h,
        session,
        driftDualModeId,
        WIN_SETTLE,
      );

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();

      const stateSvc = h.app.get(PlayerRankStateService);
      const after = await stateSvc.ensureForUser(
        mongoIdFromToken(session.accessToken),
      );
      expect(after.rank).toBe(PlayerRankNo.SAQR);
      expect(after.subTier).toBe(RankSubTier.II);
    });

    it('re-climb to prior peak (Salik→Saqr, peak already Saqr) omits rankPopUp', async () => {
      if (!driftDualModeId) return;

      const session = await h.auth('rank-popup-reclimb');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: await oneBelowBar(h, PlayerRankNo.SALIK),
        peakRankThisSeason: PlayerRankNo.SAQR,
      });

      const { settle } = await createAndSettle(
        h,
        session,
        driftDualModeId,
        WIN_SETTLE,
      );

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();

      const stateSvc = h.app.get(PlayerRankStateService);
      const after = await stateSvc.ensureForUser(
        mongoIdFromToken(session.accessToken),
      );
      expect(after.rank).toBe(PlayerRankNo.SAQR);
    });

    it('ranked loss / quit with no promote omits rankPopUp', async () => {
      if (!driftDualModeId) return;

      const session = await h.auth('rank-popup-loss');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 50,
        peakRankThisSeason: PlayerRankNo.SALIK,
      });

      const { settle } = await createAndSettle(
        h,
        session,
        driftDualModeId,
        QUIT_SETTLE,
      );

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();
    });

    it('DriftDual win without crossing promote threshold omits rankPopUp', async () => {
      if (!driftDualModeId) return;

      const session = await h.auth('rank-popup-no-cross');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 10,
        peakRankThisSeason: PlayerRankNo.SALIK,
      });

      const { settle } = await createAndSettle(h, session, driftDualModeId, {
        position: 1,
        dnf_reason: DoNotFinishReason.NONE,
        drift_score: 500,
        peak_drift_speed: 90,
        longest_drift_time: 5,
      });

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();
    });

    it('idempotent second settle omits rankPopUp', async () => {
      if (!driftDualModeId) return;
      if (!rankCatalogByNo.has(PlayerRankNo.SAQR)) return;

      const session = await h.auth('rank-popup-idempotent');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: await oneBelowBar(h, PlayerRankNo.SALIK),
        peakRankThisSeason: PlayerRankNo.SALIK,
      });

      const { matchId, settle: first } = await createAndSettle(
        h,
        session,
        driftDualModeId,
        WIN_SETTLE,
      );

      expect(first.status).toBe(200);
      expect(first.body?.rankPopUp).toBeDefined();

      const second = await request(h.server)
        .patch('/match-player-data/update')
        .set(h.authHeader(session.accessToken))
        .send({ match_id: matchId, ...WIN_SETTLE });

      expect(second.status).toBe(200);
      expect(second.body?.message).toBe('Match already settled');
      expect(second.body?.rankPopUp).toBeUndefined();
      expect(second.body?.scoreBoard).toBeUndefined();
    });

    it('Sultan X win with no higher rank omits rankPopUp', async () => {
      if (!driftDualModeId) return;

      const session = await h.auth('rank-popup-sultan');
      await seedRankState(h, session, {
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
        rankXp: 100,
        peakRankThisSeason: PlayerRankNo.SULTAN_X,
      });

      const { settle } = await createAndSettle(
        h,
        session,
        driftDualModeId,
        WIN_SETTLE,
      );

      expect(settle.status).toBe(200);
      expect(settle.body?.rankPopUp).toBeUndefined();
    });
  });
});
