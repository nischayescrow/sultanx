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
  CrewNameCheckQueryDto,
  CrewInviteTargetsQueryDto,
  CrewLeaderboardQueryDto,
  SearchCrewQueryDto,
  UpdateCrewDto,
} from './dto/crew.dto';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { CrewJoinRequestService } from '../crew-join-request/crew-join-request.service';

@Controller('crew')
export class CrewController {
  constructor(
    private readonly crewService: CrewService,
    private readonly crewSeasonScoreService: CrewSeasonScoreService,
    private readonly crewJoinRequestService: CrewJoinRequestService,
  ) {}

  /** Create a crew. Caller becomes Leader and its only member. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: FastifyRequest, @Body() dto: CreateCrewDto) {
    this.assertUser(req);
    return this.crewService.create(req.user, dto);
  }

  /** The caller's Crew, or `data: null` without one (SOC-12 entry: Find a crew vs the Crew tabs). */
  @Get('me')
  @HttpCode(HttpStatus.OK)
  mine(@Req() req: FastifyRequest) {
    this.assertUser(req);
    return this.crewService.findMine(req.user);
  }

  /** Emblems the caller's Crew owns and this season's Tier track (SOC-13, SOC-15). */
  @Get('emblems')
  @HttpCode(HttpStatus.OK)
  emblems(@Req() req: FastifyRequest) {
    this.assertUser(req);
    return this.crewService.getEmblems(req.user);
  }

  /**
   * M21 round 2 · SOC-12q / 12r "Name available": the Create crew name rules,
   * the word filter, and taken or blocked names (capitals do not count); the
   * caller's own crew name counts as free. Save checks again.
   */
  @Get('name-check')
  @HttpCode(HttpStatus.OK)
  nameCheck(@Req() req: FastifyRequest, @Query() query: CrewNameCheckQueryDto) {
    this.assertUser(req);
    return this.crewService.checkName(req.user, query.name);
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
