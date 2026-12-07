import { forwardRef, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { GameApiService } from '@/modules/game-api/game-api.service';
import { UserService } from '@/modules/user/user.service';

const BASE = '/ab/admin';
/** Staff-id fields in the game's answers, each given a `<field>_name` next to it. */
const STAFF_ID_FIELDS = ['by', 'decided_by', 'submitted_by'] as const;

/**
 * Thin pass-through to the game's `ab/admin` routes (M26 §65 M2). Reads add
 * the staff name next to each approver / decider id (approvers by person).
 */
@Injectable()
export class AbAdminProxyService {
  constructor(
    private readonly game: GameApiService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
  ) {}

  async get(path: string, req: Request) {
    const res = await this.game.get<unknown>(
      `${BASE}${path}`,
      req.headers.authorization,
    );
    return this.withNames(res);
  }

  async post(path: string, req: Request, body: unknown) {
    return this.withNames(
      await this.game.post<unknown>(
        `${BASE}${path}`,
        req.headers.authorization,
        body,
      ),
    );
  }

  async put(path: string, req: Request, body: unknown) {
    return this.withNames(
      await this.game.put<unknown>(
        `${BASE}${path}`,
        req.headers.authorization,
        body,
      ),
    );
  }

  private async withNames(res: unknown): Promise<unknown> {
    const ids = new Set<string>();
    walk(res, (o) => {
      for (const f of STAFF_ID_FIELDS) {
        if (typeof o[f] === 'string') ids.add(o[f]);
      }
    });
    if (!ids.size) return res;
    const briefs = await this.users.findBriefByIds([...ids]);
    const names = new Map(
      briefs.map((b) => [
        b.id,
        [b.firstName, b.lastName].filter(Boolean).join(' ') || b.playerId,
      ]),
    );
    walk(res, (o) => {
      for (const f of STAFF_ID_FIELDS) {
        const id = o[f];
        if (typeof id === 'string') o[`${f}_name`] = names.get(id) ?? 'Unknown';
      }
    });
    return res;
  }
}

function walk(v: unknown, visit: (o: Record<string, unknown>) => void): void {
  if (Array.isArray(v)) {
    for (const x of v) walk(x, visit);
  } else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    visit(o);
    for (const x of Object.values(o)) walk(x, visit);
  }
}
