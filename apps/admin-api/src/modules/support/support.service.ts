import { Injectable } from '@nestjs/common';
import { SuspensionRepository } from './repositories/suspension.repository';

/** Reads DriftGame's M13 support data the admin needs outside the proxy. */
@Injectable()
export class SupportService {
  constructor(private readonly suspensions: SuspensionRepository) {}

  /** The player's active suspension (`caseNo`, `endsAt`; null = permanent), if any. */
  async activeSuspension(
    userId: string,
  ): Promise<{ caseNo: string; endsAt: Date | null } | null> {
    const row = await this.suspensions.findActiveByUserId(userId);
    return row ? { caseNo: row.caseNo, endsAt: row.endsAt ?? null } : null;
  }
}
