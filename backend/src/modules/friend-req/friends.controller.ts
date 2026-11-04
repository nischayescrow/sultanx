import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { FriendsService } from './friends.service';
import {
  FriendBlockDto,
  FriendHiddenQueryDto,
  FriendSearchQueryDto,
  FriendSendDto,
} from './dto/friends.dto';

/**
 * M10 Friends suite (SOC-09) and block list (SET-13). Refusals come back as
 * `{ code, message }` for a toast; see `docs/m10-friends-client-changes.md`.
 */
@Controller('friends')
export class FriendsController {
  constructor(private readonly friends: FriendsService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** SOC-09a Friends tab. */
  @Get()
  list(@Req() req: FastifyRequest) {
    return this.friends.list(this.uid(req));
  }

  /** SOC-09d Requests tab. */
  @Get('requests')
  requests(@Req() req: FastifyRequest) {
    return this.friends.requests(this.uid(req));
  }

  /** SOC-09f Recent tab. */
  @Get('recent')
  recent(@Req() req: FastifyRequest) {
    return this.friends.recentPlayers(this.uid(req));
  }

  /** SOC-09g/h/i Add friend search. */
  @Get('search')
  search(@Req() req: FastifyRequest, @Query() q: FriendSearchQueryDto) {
    return this.friends.search(this.uid(req), q.q);
  }

  /** Add friend (also accepts their pending request: mutual, R9). */
  @Post('requests')
  @HttpCode(HttpStatus.OK)
  send(@Req() req: FastifyRequest, @Body() body: FriendSendDto) {
    return this.friends.send(this.uid(req), body.player_id);
  }

  @Post('requests/:id/accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    return this.friends.accept(this.uid(req), id);
  }

  /** Silent reject (R6). */
  @Post('requests/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    return this.friends.reject(this.uid(req), id);
  }

  /** Cancel an outgoing request. */
  @Delete('requests/:id')
  cancel(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    return this.friends.cancel(this.uid(req), id);
  }

  /** SET-13 Blocked list. */
  @Get('blocks')
  blocked(@Req() req: FastifyRequest) {
    return this.friends.blockedList(this.uid(req));
  }

  /**
   * G07 in-match comms (Chat #16 / #26): which of these Captains are blocked
   * either way with the caller. One list, no direction, so the HUD can hide
   * their Emoji and voice both ways without learning who blocked whom.
   */
  @Get('blocks/hidden')
  hidden(@Req() req: FastifyRequest, @Query() q: FriendHiddenQueryDto) {
    return this.friends.hiddenAmong(this.uid(req), q.ids.split(','));
  }

  @Post('blocks')
  @HttpCode(HttpStatus.OK)
  block(@Req() req: FastifyRequest, @Body() body: FriendBlockDto) {
    return this.friends.block(this.uid(req), body.player_id);
  }

  /** SET-13 Unblock. */
  @Delete('blocks/:playerId')
  unblock(@Req() req: FastifyRequest, @Param('playerId') playerId: string) {
    return this.friends.unblock(this.uid(req), playerId);
  }

  /** SOC-09c Remove friend. */
  @Delete(':playerId')
  remove(@Req() req: FastifyRequest, @Param('playerId') playerId: string) {
    return this.friends.remove(this.uid(req), playerId);
  }
}
