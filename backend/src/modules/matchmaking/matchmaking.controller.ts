import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { getContextLang } from '@/common/request-context/request-context';
import { MatchmakingService } from './matchmaking.service';
import { EnqueueDto } from './dto/enqueue.dto';
import type { QueueView } from './types/matchmaking.types';

/**
 * Auto Room queue (G02, PLY-01…07). Poll `GET` about every 2 s while
 * searching or matched; `matchmaking:update` pushes the same view. See
 * `docs/g02-matchmaking-client-changes.md`.
 */
@Controller('matchmaking')
export class MatchmakingController {
  constructor(private readonly queue: MatchmakingService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  @Post('queue')
  @HttpCode(HttpStatus.OK)
  async enqueue(
    @Req() req: FastifyRequest,
    @Body() body: EnqueueDto,
  ): Promise<{ data: QueueView }> {
    const userId = this.uid(req);
    return {
      data: await this.queue.enqueue(userId, body, getContextLang(userId)),
    };
  }

  @Get('queue')
  async poll(@Req() req: FastifyRequest): Promise<{ data: QueueView }> {
    return { data: await this.queue.poll(this.uid(req)) };
  }

  @Delete('queue')
  @HttpCode(HttpStatus.OK)
  async leave(@Req() req: FastifyRequest): Promise<{ data: QueueView }> {
    return { data: await this.queue.leave(this.uid(req)) };
  }
}
