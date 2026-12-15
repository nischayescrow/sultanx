import { Injectable } from '@nestjs/common';
import { ulid } from '@/common/ids/ulid';
import { ClockService } from '@/modules/clock/clock.service';
import {
  PlaySessionRepository,
  PlaySessionRow,
} from './repositories/play-session.repository';
import {
  PLAY_SESSION_IDLE_MS,
  PlaySessionCloseReason,
  PlaySessionOpenReason,
  PlaySessionView,
} from './types/play-session.types';

/**
 * Server-owned play sessions (Handoff #3, DD-R13, EL-R14): the win streak
 * counts within one session. A cold start always opens a new session; a
 * resume keeps the open one unless it has been idle for 30 minutes or more.
 * Only server time is used; idle sessions are closed lazily on the next call.
 */
@Injectable()
export class PlaySessionService {
  constructor(
    private readonly repo: PlaySessionRepository,
    private readonly clock: ClockService,
  ) {}

  async open(
    userId: string,
    reason: PlaySessionOpenReason,
  ): Promise<PlaySessionView> {
    const at = this.clock.now();
    const current = await this.repo.findOpen(userId);

    if (current) {
      if (
        reason === PlaySessionOpenReason.RESUME &&
        (await this.repo.touchIfActive(current._id, this.activeSince(at), at))
      ) {
        return this.view(current, true, at);
      }
      await this.closeExpiredOrReplaced(current, at);
    }

    const id = ulid(at);
    if (await this.repo.insertOpen({ id, userId, reason, at })) {
      return this.view({ _id: id, startedAt: at }, false, at);
    }

    // A parallel call opened a session first: both callers share it.
    const winner = await this.repo.findOpen(userId);

    if (!winner) {
      throw new Error(`Play session for ${userId} could not be opened`);
    }

    return this.view(winner, false, at);
  }

  /**
   * Records activity (e.g. a match ticket) on the player's session. Returns
   * false when the id is not the player's open session or it has gone idle.
   */
  async touch(userId: string, sessionId: string): Promise<boolean> {
    const at = this.clock.now();
    const session = await this.repo.findById(sessionId);
    if (!session?.open || String(session.userId) !== userId) return false;
    if (await this.repo.touchIfActive(sessionId, this.activeSince(at), at)) {
      return true;
    }
    await this.closeExpiredOrReplaced(session, at);
    return false;
  }

  /**
   * The session a new match ticket counts in (QA Wave 1, 409
   * `PLAY_SESSION_INVALID`). The player's own open, active session is touched
   * and kept. When the player's own session has gone idle (30 min with no
   * ticket, e.g. one long Training then the Store) or was replaced, the
   * ticket is activity after the idle time, so it counts in the player's
   * open session, or a new one (Handoff #3: a resume after ≥ 30 min idle
   * opens a new session; the win streak starts again). Returns null only
   * when the id is unknown or another player's.
   */
  async forTicket(
    userId: string,
    sessionId: string,
  ): Promise<{ id: string; renewed: boolean } | null> {
    const at = this.clock.now();
    const session = await this.repo.findById(sessionId);
    if (!session || String(session.userId) !== userId) return null;
    if (session.open) {
      if (await this.repo.touchIfActive(sessionId, this.activeSince(at), at)) {
        return { id: sessionId, renewed: false };
      }
      await this.closeExpiredOrReplaced(session, at);
    }
    const next = await this.open(userId, PlaySessionOpenReason.RESUME);
    return { id: next.play_session_id, renewed: true };
  }

  /** The player's open, non-idle session id, or null. */
  async currentId(userId: string): Promise<string | null> {
    const session = await this.repo.findOpen(userId);
    if (!session) return null;
    const idleFor = this.clock.now().getTime() - session.lastSeenAt.getTime();
    return idleFor < PLAY_SESSION_IDLE_MS ? session._id : null;
  }

  /**
   * BF53 · NT-014 ('Next session'): when the Captain's open, non-idle session
   * started; null when none is open (the next request opens one).
   */
  async currentStartedAt(userId: string): Promise<Date | null> {
    const session = await this.repo.findOpen(userId);
    if (!session) return null;
    const idleFor = this.clock.now().getTime() - session.lastSeenAt.getTime();
    return idleFor < PLAY_SESSION_IDLE_MS ? session.startedAt : null;
  }

  /** Account purge (`play-sessions` step). */
  deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    return this.repo.deleteByUserId(userId);
  }

  private activeSince(at: Date): Date {
    return new Date(at.getTime() - PLAY_SESSION_IDLE_MS);
  }

  /** Idle sessions end 30 min after their last activity; otherwise a cold start ends it now. */
  private async closeExpiredOrReplaced(
    session: PlaySessionRow,
    at: Date,
  ): Promise<void> {
    const idleEnd = session.lastSeenAt.getTime() + PLAY_SESSION_IDLE_MS;
    if (idleEnd <= at.getTime()) {
      await this.repo.close(
        session._id,
        PlaySessionCloseReason.IDLE,
        new Date(idleEnd),
      );
    } else {
      await this.repo.close(session._id, PlaySessionCloseReason.COLD_START, at);
    }
  }

  private view(
    session: { _id: string; startedAt: Date },
    resumed: boolean,
    at: Date,
  ): PlaySessionView {
    return {
      play_session_id: session._id,
      resumed,
      started_at: session.startedAt.getTime(),
      server_time: at.getTime(),
      idle_timeout_s: PLAY_SESSION_IDLE_MS / 1000,
    };
  }

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.repo.findForExport(userId);
  }
}
