import {
  BadRequestException,
  Body,
  Controller,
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
import { getContextLang } from '@/common/request-context/request-context';
import { CustomRoomService } from './custom-room.service';
import {
  ClubChallengeDto,
  CreateRoomDto,
  JoinRoomDto,
  ListRoomsDto,
  PlayerRefDto,
  ROOM_CODE_PATTERN,
} from './dto/custom-room.dto';
import type {
  FriendRoomRow,
  RoomListView,
  RoomView,
} from './types/custom-room.types';

/**
 * Custom Rooms (G05, ROOM-01…07, 10). Lobby clients poll `GET /:id` every
 * 5 s (it is also the presence heartbeat); `custom-room:update` nudges a
 * re-read sooner. See `docs/g05-custom-rooms-client-changes.md`.
 */
@Controller('custom-rooms')
export class CustomRoomController {
  constructor(private readonly rooms: CustomRoomService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  private code(id: string): string {
    if (!ROOM_CODE_PATTERN.test(id)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'ROOM_ID_INVALID',
        message: 'Room ID is 4 digits (1000–9999)',
      });
    }
    return id;
  }

  @Get()
  async list(
    @Req() req: FastifyRequest,
    @Query() q: ListRoomsDto,
  ): Promise<{ data: RoomListView }> {
    return { data: await this.rooms.list(this.uid(req), q.mode) };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Req() req: FastifyRequest,
    @Body() body: CreateRoomDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return { data: await this.rooms.create(u, body, getContextLang(u)) };
  }

  @Get('mine')
  async mine(@Req() req: FastifyRequest): Promise<{ data: RoomView | null }> {
    const u = this.uid(req);
    return { data: await this.rooms.mine(u, getContextLang(u)) };
  }

  @Get('friends')
  async friends(
    @Req() req: FastifyRequest,
  ): Promise<{ data: FriendRoomRow[] }> {
    return { data: await this.rooms.friendRooms(this.uid(req)) };
  }

  @Post('friends/join')
  @HttpCode(HttpStatus.OK)
  async joinFriend(
    @Req() req: FastifyRequest,
    @Body() body: PlayerRefDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.joinFriend(u, body.player_id, getContextLang(u)),
    };
  }

  /** SOC-09 Spectate row (G08, Replay #6–10): watch a friend's running match. */
  @Post('friends/spectate')
  @HttpCode(HttpStatus.OK)
  async spectateFriend(
    @Req() req: FastifyRequest,
    @Body() body: PlayerRefDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.spectateFriend(
        u,
        body.player_id,
        getContextLang(u),
      ),
    };
  }

  @Post('invites/:inviteId/accept')
  @HttpCode(HttpStatus.OK)
  async accept(
    @Req() req: FastifyRequest,
    @Param('inviteId') inviteId: string,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.acceptInvite(u, inviteId, getContextLang(u)),
    };
  }

  @Post('invites/:inviteId/decline')
  @HttpCode(HttpStatus.OK)
  async decline(
    @Req() req: FastifyRequest,
    @Param('inviteId') inviteId: string,
  ): Promise<{ data: { declined: true } }> {
    await this.rooms.declineInvite(this.uid(req), inviteId);
    return { data: { declined: true } };
  }

  @Get(':id')
  async read(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.read(u, this.code(id), getContextLang(u)),
    };
  }

  /** SOC-19 (G08): watch this room's running match; friends of a player, ≤ 5. */
  @Post(':id/spectate')
  @HttpCode(HttpStatus.OK)
  async spectate(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.spectate(u, this.code(id), getContextLang(u)),
    };
  }

  /** HUD-24 leave: frees the spectator slot. */
  @Post(':id/spectate/leave')
  @HttpCode(HttpStatus.OK)
  async unwatch(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
  ): Promise<{ data: { left: boolean } }> {
    return { data: await this.rooms.unwatch(this.uid(req), this.code(id)) };
  }

  @Post(':id/join')
  @HttpCode(HttpStatus.OK)
  async join(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: JoinRoomDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.join(u, this.code(id), body, getContextLang(u)),
    };
  }

  @Post(':id/leave')
  @HttpCode(HttpStatus.OK)
  async leave(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
  ): Promise<{ data: { left: boolean } }> {
    return { data: await this.rooms.leave(this.uid(req), this.code(id)) };
  }

  @Post(':id/kick')
  @HttpCode(HttpStatus.OK)
  async kick(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: PlayerRefDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.kick(
        u,
        this.code(id),
        body.player_id,
        getContextLang(u),
      ),
    };
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  async start(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.start(u, this.code(id), getContextLang(u)),
    };
  }

  @Post(':id/invites')
  @HttpCode(HttpStatus.OK)
  async invite(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: PlayerRefDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.invite(
        u,
        this.code(id),
        body.player_id,
        getContextLang(u),
      ),
    };
  }

  @Post(':id/club/challenge')
  @HttpCode(HttpStatus.OK)
  async clubChallenge(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: ClubChallengeDto,
  ): Promise<{ data: RoomView }> {
    const u = this.uid(req);
    return {
      data: await this.rooms.clubChallenge(
        u,
        this.code(id),
        body,
        getContextLang(u),
      ),
    };
  }
}
