import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { NotifAdminService, type Actor } from './notif-admin.service';
import {
  approveBody,
  campaignBody,
  campaignListQuery,
  commentBody,
  killSwitchBody,
  lintBody,
  monthQuery,
  clashQuery,
  reasonBody,
  rescheduleBody,
  templateBody,
  testDeviceBody,
  testSendBody,
} from './dto/notif-admin.schemas';

const { LIVE_OPS, DESIGN, MARKETING, VIEWER, LEAD } = UserRole;

/**
 * Role matrix (admin canvas review §5; ADMIN always passes):
 * - 22 campaigns: create LIVE_OPS/MARKETING, approve LEAD, read + VIEWER;
 * - 23 templates/test send: edit LIVE_OPS/MARKETING, approve LEAD, read + VIEWER;
 * - 24/25 scheduler, monitor: pause LIVE_OPS, read + DESIGN;
 * - 26 kill switch: ADMIN only (password), read LIVE_OPS/VIEWER/LEAD;
 * - 27/28 segments, analytics; 29 guardrails: read for every role but SUPPORT.
 */
const CAMPAIGN_READ = [LIVE_OPS, MARKETING, VIEWER, LEAD];
const CAMPAIGN_EDIT = [LIVE_OPS, MARKETING];
const ALL_READ = [LIVE_OPS, DESIGN, MARKETING, VIEWER, LEAD];

/** Notification admin API (Notifications › API sheet, ADM-22…29, M07). */
@Controller('v1/admin')
export class NotifAdminController {
  constructor(private readonly admin: NotifAdminService) {}

  // ── Catalog + templates ──

  @AdminRead(...ALL_READ)
  @Get('notif/catalog')
  catalog() {
    return { data: this.admin.catalog() };
  }

  /** BF14: LY-05 campaign tests for the Campaign Builder's experiment picker. */
  @AdminRead(...CAMPAIGN_READ)
  @Get('notif/experiments')
  async experiments() {
    return { data: await this.admin.campaignExperiments() };
  }

  @AdminRead(...CAMPAIGN_READ)
  @Get('templates')
  async templates(@Query('nt') nt?: string) {
    return { data: await this.admin.listTemplates(nt) };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('templates')
  async createTemplate(@Req() req: FastifyRequest, @Body() body: unknown) {
    return {
      data: await this.admin.createTemplate(
        parseBody(templateBody, body),
        actorOf(req),
      ),
    };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('templates/:id/submit')
  @HttpCode(HttpStatus.OK)
  async submitTemplate(@Param('id') id: string) {
    return { data: await this.admin.submitTemplate(id) };
  }

  @AdminOnly(LEAD)
  @Post('templates/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approveTemplate(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = parseBody(approveBody, body);
    return {
      data: await this.admin.approveTemplate(id, actorOf(req), parsed.password),
    };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('templates/:id/archive')
  @HttpCode(HttpStatus.OK)
  async archiveTemplate(@Param('id') id: string) {
    return { data: await this.admin.archiveTemplate(id) };
  }

  /** Linter preview; changes nothing. */
  @AdminRead(...CAMPAIGN_READ)
  @Post('notif/lint')
  @HttpCode(HttpStatus.OK)
  lint(@Body() body: unknown) {
    return { data: this.admin.lint(parseBody(lintBody, body)) };
  }

  // ── Campaigns ──

  @AdminRead(...CAMPAIGN_READ)
  @Get('campaigns')
  async campaigns(@Query() query: Record<string, unknown>) {
    return this.admin.listCampaigns(parseBody(campaignListQuery, query ?? {}));
  }

  /** BF34b NEW-16 · ADM-25 opt-out ticker (same readers as the monitor). */
  @AdminRead(...ALL_READ)
  @Get('notif/optout-ticker')
  async optoutTicker() {
    return { data: await this.admin.optoutTicker() };
  }

  @AdminRead(...ALL_READ)
  @Get('campaigns/running')
  async running() {
    return { data: await this.admin.monitor() };
  }

  @AdminRead(...CAMPAIGN_READ)
  @Get('campaigns/caps-preview')
  async capsPreview(@Query('segment_id') segmentId: string) {
    return { data: await this.admin.capsPreview(String(segmentId ?? '')) };
  }

  /** TC-887 · ADM-24: players who would get both this campaign and another on `date`. */
  @AdminRead(...CAMPAIGN_READ)
  @Get('campaigns/:id/clash')
  async clash(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    return {
      data: await this.admin.clash(id, parseBody(clashQuery, query ?? {}).date),
    };
  }

  @AdminRead(...CAMPAIGN_READ)
  @Get('campaigns/:id')
  async campaign(@Param('id') id: string) {
    return { data: await this.admin.getCampaign(id) };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('campaigns')
  async create(@Req() req: FastifyRequest, @Body() body: unknown) {
    return {
      data: await this.admin.createCampaign(
        parseBody(campaignBody, body),
        actorOf(req),
      ),
    };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Patch('campaigns/:id')
  async update(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return {
      data: await this.admin.updateCampaign(
        id,
        parseBody(campaignBody, body),
        actorOf(req),
      ),
    };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('campaigns/:id/submit')
  @HttpCode(HttpStatus.OK)
  async submit(@Req() req: FastifyRequest, @Param('id') id: string) {
    return { data: await this.admin.submitCampaign(id, actorOf(req)) };
  }

  @AdminOnly(LEAD)
  @Post('campaigns/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = parseBody(approveBody, body);
    return {
      data: await this.admin.approveCampaign(
        id,
        actorOf(req),
        parsed.password,
        parsed.comment,
      ),
    };
  }

  @AdminOnly(LEAD)
  @Post('campaigns/:id/request-changes')
  @HttpCode(HttpStatus.OK)
  async requestChanges(@Param('id') id: string, @Body() body: unknown) {
    return {
      data: await this.admin.requestChanges(
        id,
        parseBody(commentBody, body).comment,
      ),
    };
  }

  @AdminOnly(LIVE_OPS)
  @Post('campaigns/:id/pause')
  @HttpCode(HttpStatus.OK)
  async pause(@Param('id') id: string, @Body() body: unknown) {
    return {
      data: await this.admin.pauseCampaign(
        id,
        parseBody(reasonBody, body).reason,
      ),
    };
  }

  @AdminOnly(LIVE_OPS)
  @Post('campaigns/:id/resume')
  @HttpCode(HttpStatus.OK)
  async resume(@Param('id') id: string) {
    return { data: await this.admin.resumeCampaign(id) };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('campaigns/:id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@Param('id') id: string, @Body() body: unknown) {
    return {
      data: await this.admin.cancelCampaign(
        id,
        parseBody(reasonBody, body).reason,
      ),
    };
  }

  @AdminOnly(LIVE_OPS)
  @Post('campaigns/:id/reschedule')
  @HttpCode(HttpStatus.OK)
  async reschedule(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = parseBody(rescheduleBody, body);
    return {
      data: await this.admin.rescheduleCampaign(
        id,
        parsed.schedule,
        actorOf(req),
      ),
    };
  }

  @AdminRead(...ALL_READ)
  @Get('notif/schedule')
  async schedule(@Query() query: Record<string, unknown>) {
    return {
      data: await this.admin.calendar(parseBody(monthQuery, query ?? {}).month),
    };
  }

  // ── Test send ──

  @AdminRead(...CAMPAIGN_READ)
  @Get('test-devices')
  async testDevices() {
    return { data: await this.admin.listTestDevices() };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('test-devices')
  async addTestDevice(@Req() req: FastifyRequest, @Body() body: unknown) {
    const parsed = parseBody(testDeviceBody, body);
    return {
      data: await this.admin.addTestDevice(
        parsed.player_id,
        parsed.label,
        actorOf(req),
      ),
    };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Delete('test-devices/:id')
  async removeTestDevice(@Param('id') id: string) {
    return { data: await this.admin.removeTestDevice(id) };
  }

  /** BF34b #14 (N-08): this staff member's test sends left this hour. */
  @AdminRead(...CAMPAIGN_READ)
  @Get('test-send/quota')
  async testQuota(@Req() req: FastifyRequest) {
    return { data: await this.admin.testQuota(actorOf(req).id) };
  }

  @AdminOnly(...CAMPAIGN_EDIT)
  @Post('test-send')
  @HttpCode(HttpStatus.OK)
  async testSend(@Req() req: FastifyRequest, @Body() body: unknown) {
    return {
      data: await this.admin.testSend(
        parseBody(testSendBody, body),
        actorOf(req),
      ),
    };
  }

  // ── Segments, kill switch, guardrails, analytics ──

  @AdminRead(...ALL_READ)
  @Get('segments')
  async segments() {
    return { data: await this.admin.segments() };
  }

  @AdminRead(...ALL_READ)
  @Get('segments/:id/preview')
  async segmentPreview(@Param('id') id: string) {
    return { data: await this.admin.segmentPreview(id) };
  }

  @AdminRead(LIVE_OPS, VIEWER, LEAD)
  @Get('killswitch')
  async killSwitchState() {
    return { data: await this.admin.killSwitchState() };
  }

  /** ADMIN only, password re-check, mandatory reason; audited. */
  @AdminOnly()
  @Post('killswitch')
  @HttpCode(HttpStatus.OK)
  async killSwitch(@Req() req: FastifyRequest, @Body() body: unknown) {
    return {
      data: await this.admin.killSwitch(
        parseBody(killSwitchBody, body),
        actorOf(req),
      ),
    };
  }

  @AdminRead(...ALL_READ)
  @Get('notif/guardrails')
  async guardrails() {
    return { data: await this.admin.guardrails() };
  }

  @AdminRead(...ALL_READ)
  @Get('analytics/campaign/:id')
  async scorecard(@Param('id') id: string) {
    return { data: await this.admin.scorecard(id) };
  }

  @AdminRead(...ALL_READ)
  @Get('analytics/categories')
  async categories() {
    return { data: await this.admin.categoryHealth() };
  }
}

function actorOf(req: FastifyRequest): Actor {
  // AdminGuard sets the role before the handler runs.
  if (req.staffRole === undefined || !req.user) throw new ForbiddenException();
  return { id: req.user, role: req.staffRole };
}
