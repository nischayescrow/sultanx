import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ClockService } from '@/modules/clock/clock.service';
import { TicketService, TICKET_INVALID } from './ticket.service';
import type { TicketClaims } from './types/match.types';

export const MATCH_TICKET_HEADER = 'x-match-ticket';
export const TICKET_FOREIGN = 'TICKET_FOREIGN';

export type MatchTicketRequest = FastifyRequest & {
  matchTicket?: TicketClaims;
  params: { id?: string };
};

/**
 * Every match call carries `X-Match-Ticket` next to the access token
 * (P1 plan §2.1). Runs after the global AuthGuard: the ticket must be valid
 * and unexpired (401), and belong to the caller and this match (403).
 */
@Injectable()
export class MatchTicketGuard implements CanActivate {
  constructor(
    private readonly tickets: TicketService,
    private readonly clock: ClockService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<MatchTicketRequest>();
    const raw = req.headers[MATCH_TICKET_HEADER];
    const token = Array.isArray(raw) ? raw[0] : raw;
    if (!token) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: TICKET_INVALID,
        message: 'X-Match-Ticket header is required',
      });
    }
    const claims = this.tickets.verify(token, this.clock.now().getTime());
    if (claims.user_id !== req.user || claims.match_id !== req.params.id) {
      throw new ForbiddenException({
        statusCode: 403,
        code: TICKET_FOREIGN,
        message: 'This ticket is not yours or not for this match',
      });
    }
    req.matchTicket = claims;
    return true;
  }
}
