import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { CrewService } from './crew.service';
import {
  CreateCrewDto,
  CrewFieldsQueryDto,
  CrewInviteTargetsQueryDto,
  CrewLeaderboardQueryDto,
  SearchCrewQueryDto,
  UpdateCrewDto,
} from './dto/crew.dto';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { CrewJoinRequestService } from '../crew-join-request/crew-join-request.service';
import { CrewConfigService } from '../crew-config/crew-config.service';

@Controller('crew')
export class CrewController {
  constructor(
    private readonly crewService: CrewService,
    private readonly crewSeasonScoreService: CrewSeasonScoreService,
    private readonly crewJoinRequestService: CrewJoinRequestService,
    private readonly crewConfigService: CrewConfigService,
  ) {}

  /** Create a crew. Caller becomes Leader and its only member. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: FastifyRequest, @Body() dto: CreateCrewDto) {
    this.assertUser(req);
    return this.crewService.create(req.user, dto);
  }

  /** Emblem ids the create screen can offer. */
  @Get('emblems')
  @HttpCode(HttpStatus.OK)
  emblems(@Req() req: FastifyRequest) {
    this.assertUser(req);
    return this.crewConfigService.getActiveEmblemIds();
  }

  /** Public crew directory. `q` matches name or tag. At most 100 rows. */
  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(@Req() req: FastifyRequest, @Query() query: SearchCrewQueryDto) {
    this.assertUser(req);
    return this.crewService.search(req.user, query.q);
  }

  /** Seasonal crew leaderboard list for the active season. */
  @Get('leaderboard')
  @HttpCode(HttpStatus.OK)
  leaderboard(
    @Req() req: FastifyRequest,
    @Query() query: CrewLeaderboardQueryDto,
  ) {
    this.assertUser(req);
    return this.crewSeasonScoreService.getLeaderboard(
      req.user,
      query.limit ?? 50,
      query.page ?? 0,
    );
  }

  /** Pending join requests for the caller's crew, plus the size bar. */
  @Get('join-requests')
  @HttpCode(HttpStatus.OK)
  joinRequests(@Req() req: FastifyRequest) {
    this.assertUser(req);
    return this.crewJoinRequestService.listJoinRequests(req.user);
  }

  /** Friends or recent players the caller can invite. Leader or Officer only. */
  @Get('invite-targets')
  @HttpCode(HttpStatus.OK)
  inviteTargets(
    @Req() req: FastifyRequest,
    @Query() query: CrewInviteTargetsQueryDto,
  ) {
    this.assertUser(req);
    return this.crewJoinRequestService.listInviteTargets(req.user, query.tab);
  }

  /** Pending crew invites sent to the caller. */
  @Get('invites/received')
  @HttpCode(HttpStatus.OK)
  invitesReceived(@Req() req: FastifyRequest) {
    this.assertUser(req);
    return this.crewJoinRequestService.listInvitesReceived(req.user);
  }

  /** Crew snapshot, optionally field-filtered. Full payload is cached in Redis. */
  @Get(':id')
  @HttpCode(HttpStatus.OK)
  findOne(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
    @Query() query: CrewFieldsQueryDto,
  ) {
    this.assertUser(req);
    return this.crewService.findById(req.user, id, query.fields);
  }

  /** Leader updates the crew card, or promotes, demotes, transfers, or removes a member. Any member can remove themself; the leader must hand over leadership first. Only the leader can demote an officer to a member. */
  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  update(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: UpdateCrewDto,
  ) {
    this.assertUser(req);
    return this.crewService.update(req.user, id, dto);
  }

  /** Leader deletes the crew, its members, requests, and season scores. */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(
    @Req() req: FastifyRequest,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    this.assertUser(req);
    return this.crewService.remove(req.user, id);
  }

  private assertUser(req: FastifyRequest): void {
    if (!req.user) {
      throw new UnauthorizedException();
    }
  }
}
