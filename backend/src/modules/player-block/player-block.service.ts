import { Injectable } from '@nestjs/common';
import { PlayerBlockRepository } from './repositories/player-block.repository';

/**
 * The block list (Friend System R21–R25, M10). Only the list itself lives
 * here; ending a friendship on block is the friends flow's job
 * (`FriendsService.block`). Chat (M11) and room invites (G05) read
 * `isBlockedBy` from here.
 */
@Injectable()
export class PlayerBlockService {
  constructor(private readonly repo: PlayerBlockRepository) {}

  /** True when the block is new (a repeat block changes nothing). */
  add(blockerId: string, blockedId: string): Promise<boolean> {
    return this.repo.upsert(blockerId, blockedId);
  }

  remove(blockerId: string, blockedId: string): Promise<boolean> {
    return this.repo.remove(blockerId, blockedId);
  }

  /** `targetId` blocked `viewerId`: the viewer must not find or reach them (R22). */
  isBlockedBy(viewerId: string, targetId: string): Promise<boolean> {
    return this.repo.exists(targetId, viewerId);
  }

  /** `viewerId` blocked `targetId`. */
  hasBlocked(viewerId: string, targetId: string): Promise<boolean> {
    return this.repo.exists(viewerId, targetId);
  }

  /** Players this Captain blocked, newest first (SET-13). */
  listBlocked(userId: string): Promise<string[]> {
    return this.repo.listBlocked(userId);
  }

  /** Players who blocked this Captain. */
  listBlockers(userId: string): Promise<string[]> {
    return this.repo.listBlockers(userId);
  }

  deleteByUserId(userId: string): Promise<void> {
    return this.repo.deleteByUserId(userId);
  }
}
