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
} from '@nestjs/common';
import type { Request } from 'express';
import { AnyStaff, RequirePermission } from '@/common/access/access.decorators';
import { GameApiService } from '@/modules/game-api/game-api.service';

type Payload = Record<string, unknown>;

/**
 * ADM-22…29 Notifications (M07): pushes are built in DriftGame (decision
 * 2026-10-22), so every route forwards to its `/v1/admin` notification API
 * with the staff member's own token. DriftGame applies the role matrix
 * (campaign edit LIVE_OPS/MARKETING, approve LEAD, kill switch ADMIN), the
 * password re-checks, the audit log and every send guardrail.
 */
@RequirePermission('notifications')
@Controller('admin/notif')
export class NotifController {
  constructor(private readonly game: GameApiService) {}

  // ── Catalog, lint ──

  @Get('catalog')
  catalog(@Req() req: Request) {
    return this.get(req, '/v1/admin/notif/catalog');
  }

  /** BF14: LY-05 campaign tests (EX-034 / EX-035) for the builder's picker. */
  @Get('experiments')
  experiments(@Req() req: Request) {
    return this.get(req, '/v1/admin/notif/experiments');
  }

  @Post('lint')
  @RequirePermission('notifications', 'read')
  @HttpCode(HttpStatus.OK)
  lint(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/notif/lint', body);
  }

  // ── Templates + test send (ADM-23) ──

  @Get('templates')
  templates(@Req() req: Request, @Query() query: Payload) {
    return this.get(req, '/v1/admin/templates', query);
  }

  @Post('templates')
  createTemplate(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/templates', body);
  }

  @Post('templates/:id/:action')
  @HttpCode(HttpStatus.OK)
  templateAction(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('action') action: string,
    @Body() body: Payload,
  ) {
    return this.post(
      req,
      `/v1/admin/templates/${seg(id)}/${seg(action)}`,
      body,
    );
  }

  @Get('test-devices')
  testDevices(@Req() req: Request) {
    return this.get(req, '/v1/admin/test-devices');
  }

  @Post('test-devices')
  addTestDevice(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/test-devices', body);
  }

  @Delete('test-devices/:id')
  removeTestDevice(@Req() req: Request, @Param('id') id: string) {
    return this.game.delete(
      `/v1/admin/test-devices/${seg(id)}`,
      req.headers.authorization,
    );
  }

  @Post('test-send')
  @HttpCode(HttpStatus.OK)
  testSend(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/test-send', body);
  }

  /** BF34b fix 26: remaining test sends today (game limit 20 per day). */
  @Get('test-send/quota')
  testSendQuota(@Req() req: Request) {
    return this.get(req, '/v1/admin/test-send/quota');
  }

  // ── Push image (ADM-23a, NEW-14) ──

  @Get('media/status')
  mediaStatus(@Req() req: Request) {
    return this.get(req, '/v1/admin/media/status');
  }

  /** `{content_type, data_base64}`; the game checks type, size and signature. */
  @Post('media/images')
  uploadImage(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/media/images', body);
  }

  // ── Campaigns (ADM-22, 24, 25) ──

  @Get('campaigns')
  campaigns(@Req() req: Request, @Query() query: Payload) {
    return this.get(req, '/v1/admin/campaigns', query);
  }

  @Get('campaigns/running')
  running(@Req() req: Request) {
    return this.get(req, '/v1/admin/campaigns/running');
  }

  @Get('campaigns/caps-preview')
  capsPreview(@Req() req: Request, @Query() query: Payload) {
    return this.get(req, '/v1/admin/campaigns/caps-preview', query);
  }

  /** TC-887 · ADM-24 drag preview: players who would get both campaigns that day. */
  @Get('campaigns/:id/clash')
  clash(@Req() req: Request, @Param('id') id: string, @Query() query: Payload) {
    return this.get(req, `/v1/admin/campaigns/${seg(id)}/clash`, query);
  }

  @Get('campaigns/:id')
  campaign(@Req() req: Request, @Param('id') id: string) {
    return this.get(req, `/v1/admin/campaigns/${seg(id)}`);
  }

  @Post('campaigns')
  createCampaign(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/campaigns', body);
  }

  @Patch('campaigns/:id')
  updateCampaign(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Payload,
  ) {
    return this.game.patch(
      `/v1/admin/campaigns/${seg(id)}`,
      req.headers.authorization,
      body ?? {},
    );
  }

  /** submit, approve, request-changes, pause, resume, cancel, reschedule. */
  @Post('campaigns/:id/:action')
  @HttpCode(HttpStatus.OK)
  campaignAction(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('action') action: string,
    @Body() body: Payload,
  ) {
    return this.post(
      req,
      `/v1/admin/campaigns/${seg(id)}/${seg(action)}`,
      body,
    );
  }

  @Get('schedule')
  schedule(@Req() req: Request, @Query() query: Payload) {
    return this.get(req, '/v1/admin/notif/schedule', query);
  }

  // ── Segments, kill switch, guardrails, analytics (ADM-26…29) ──

  @Get('segments')
  segments(@Req() req: Request) {
    return this.get(req, '/v1/admin/segments');
  }

  /**
   * NEW-15: "Request new segment" and the request list, open to every admin
   * role (Maulik §103 #5): a ticket and an audit row only, no segment edits.
   */
  @Get('segments/requests')
  @AnyStaff()
  segmentRequests(@Req() req: Request) {
    return this.get(req, '/v1/admin/segments/requests');
  }

  @Post('segments/requests')
  @AnyStaff()
  requestSegment(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/segments/requests', body);
  }

  /**
   * Maulik §108 #7 (interim until Ashish answers §68): Requested → In build
   * → Live. The game lets only ADMIN move a request and writes the audit
   * row.
   */
  @Post('segments/requests/:id/status')
  moveSegmentRequest(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Payload,
  ) {
    return this.post(
      req,
      `/v1/admin/segments/requests/${seg(id)}/status`,
      body,
    );
  }

  @Get('segments/:id/preview')
  segmentPreview(@Req() req: Request, @Param('id') id: string) {
    return this.get(req, `/v1/admin/segments/${seg(id)}/preview`);
  }

  @Get('killswitch')
  killSwitchState(@Req() req: Request) {
    return this.get(req, '/v1/admin/killswitch');
  }

  /** DriftGame: ADMIN only, password re-check, reason required. */
  @Post('killswitch')
  @HttpCode(HttpStatus.OK)
  killSwitch(@Req() req: Request, @Body() body: Payload) {
    return this.post(req, '/v1/admin/killswitch', body);
  }

  @Get('guardrails')
  guardrails(@Req() req: Request) {
    return this.get(req, '/v1/admin/notif/guardrails');
  }

  /** NEW-16: ADM-25 opt-out ticker (last 60 min / 24 h). */
  @Get('optout-ticker')
  optoutTicker(@Req() req: Request) {
    return this.get(req, '/v1/admin/notif/optout-ticker');
  }

  @Get('analytics/campaign/:id')
  scorecard(@Req() req: Request, @Param('id') id: string) {
    return this.get(req, `/v1/admin/analytics/campaign/${seg(id)}`);
  }

  @Get('analytics/categories')
  categories(@Req() req: Request) {
    return this.get(req, '/v1/admin/analytics/categories');
  }

  private get(req: Request, path: string, query?: Payload) {
    return this.game.get(path + queryOf(query), req.headers.authorization);
  }

  private post(req: Request, path: string, body: Payload | undefined) {
    return this.game.post(path, req.headers.authorization, body ?? {});
  }
}

/** One path segment (ids and action names only). */
function seg(value: string): string {
  return encodeURIComponent(value);
}

function queryOf(query: Payload | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v == null || v === '') continue;
    for (const item of Array.isArray(v) ? v : [v])
      params.append(k, String(item));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}
