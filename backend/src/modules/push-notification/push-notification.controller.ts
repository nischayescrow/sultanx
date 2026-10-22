import {
  BadRequestException,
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
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '@/modules/auth/auth.service';
import { isObjectIdOrHexString } from 'mongoose';
import {
  AddGroupMembersDto,
  CreateNotificationGroupDto,
  CreateTestPhoneDto,
  KillSwitchDto,
  PreviewPushDto,
  ReturnCampaignDto,
  SavePushDraftDto,
  SendPushDto,
  TestPushDto,
  UpdateGuardrailsDto,
  UpdateNotificationGroupDto,
  ApproveCampaignDto,
  RescheduleCampaignDto,
} from './dto/push-notification.dto';
import { PushNotificationService } from './push-notification.service';
import { PushAccessGuard } from './push-access.guard';
import { RequirePermission } from '@/common/access/access.decorators';

@UseGuards(PushAccessGuard)
@RequirePermission('notifications')
@Controller('admin/push-notification')
export class PushNotificationController {
  constructor(
    private readonly pushService: PushNotificationService,
    private readonly auth: AuthService,
  ) {}

  @Get('group/search')
  @HttpCode(HttpStatus.OK)
  searchGroups(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    return this.pushService.searchGroups(text, limit, page);
  }

  @Post('group/create')
  @HttpCode(HttpStatus.CREATED)
  createGroup(@Req() req: Request, @Body() dto: CreateNotificationGroupDto) {
    return this.pushService.createGroup(dto, req.user);
  }

  @Patch('group/update/:id')
  @HttpCode(HttpStatus.OK)
  updateGroup(
    @Param('id') id: string,
    @Body() dto: UpdateNotificationGroupDto,
  ) {
    this.assertId(id, 'group');
    return this.pushService.updateGroup(id, dto);
  }

  @Delete('group/delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteGroup(@Param('id') id: string) {
    this.assertId(id, 'group');
    return this.pushService.deleteGroup(id);
  }

  @Get('group/:id/members')
  @HttpCode(HttpStatus.OK)
  listMembers(
    @Param('id') id: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    this.assertId(id, 'group');
    return this.pushService.listMembers(id, limit, page);
  }

  @Post('group/:id/members')
  @HttpCode(HttpStatus.OK)
  addMembers(@Param('id') id: string, @Body() dto: AddGroupMembersDto) {
    this.assertId(id, 'group');
    return this.pushService.addMembers(id, dto);
  }

  @Delete('group/:id/members/:userId')
  @HttpCode(HttpStatus.OK)
  removeMember(@Param('id') id: string, @Param('userId') userId: string) {
    this.assertId(id, 'group');
    this.assertId(userId, 'user');
    return this.pushService.removeMember(id, userId);
  }

  @Get('campaign/search')
  @HttpCode(HttpStatus.OK)
  searchCampaigns(
    @Query('text') text: string,
    @Query('status') status: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    return this.pushService.searchCampaigns(text, status, limit, page);
  }

  @Get('campaign/find/:id')
  @HttpCode(HttpStatus.OK)
  findCampaign(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.findCampaign(id);
  }

  @Post('campaign/draft')
  @HttpCode(HttpStatus.CREATED)
  saveDraft(@Req() req: Request, @Body() dto: SavePushDraftDto) {
    return this.pushService.saveDraft(dto, req.user);
  }

  @Patch('campaign/update/:id')
  @HttpCode(HttpStatus.OK)
  updateDraft(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: SavePushDraftDto,
  ) {
    this.assertId(id, 'notification');
    return this.pushService.saveDraft(dto, req.user, id);
  }

  @Post('campaign/send')
  @HttpCode(HttpStatus.OK)
  send(@Req() req: Request, @Body() dto: SendPushDto) {
    return this.pushService.send(dto, req.user);
  }

  @Post('campaign/review')
  @HttpCode(HttpStatus.OK)
  submitReview(@Req() req: Request, @Body() dto: SendPushDto) {
    return this.pushService.submitReview(dto, req.user);
  }

  @Get('campaign/review/:id')
  @HttpCode(HttpStatus.OK)
  reviewDetail(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.reviewDetail(id);
  }

  @Post('campaign/approve/:id')
  @HttpCode(HttpStatus.OK)
  approve(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: ApproveCampaignDto,
  ) {
    this.assertId(id, 'notification');
    return this.pushService.approve(id, dto, req.user);
  }

  @Post('campaign/return/:id')
  @HttpCode(HttpStatus.OK)
  returnToDraft(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: ReturnCampaignDto,
  ) {
    this.assertId(id, 'notification');
    return this.pushService.returnToDraft(id, dto, req.user);
  }

  @Post('campaign/test')
  @HttpCode(HttpStatus.OK)
  sendTest(@Req() req: Request, @Body() dto: TestPushDto) {
    return this.pushService.sendTest(dto, req.user);
  }

  @Get('test-phone')
  @HttpCode(HttpStatus.OK)
  listTestPhones(@Req() req: Request) {
    return this.pushService.listTestPhones(req.user);
  }

  @Post('test-phone')
  @HttpCode(HttpStatus.CREATED)
  addTestPhone(@Req() req: Request, @Body() dto: CreateTestPhoneDto) {
    return this.pushService.addTestPhone(dto, req.user);
  }

  @Delete('test-phone/:id')
  @HttpCode(HttpStatus.OK)
  removeTestPhone(@Req() req: Request, @Param('id') id: string) {
    this.assertId(id, 'team phone');
    return this.pushService.removeTestPhone(id, req.user);
  }

  @Get('guardrails')
  @HttpCode(HttpStatus.OK)
  guardrails() {
    return this.pushService.getGuardrails();
  }

  /** Every flip re-asks the password (decision 2026-10-22, replaces 2FA). */
  @Post('killswitch')
  @HttpCode(HttpStatus.OK)
  async killSwitch(@Req() req: Request, @Body() dto: KillSwitchDto) {
    await this.auth.assertPassword(req.user, dto.password);
    return this.pushService.setKillSwitch(dto, req.user);
  }

  @Patch('guardrails')
  @HttpCode(HttpStatus.OK)
  updateGuardrails(@Req() req: Request, @Body() dto: UpdateGuardrailsDto) {
    return this.pushService.updateGuardrails(dto, req.user);
  }

  @Get('audit/search')
  @HttpCode(HttpStatus.OK)
  searchAudit(
    @Query('actor') actor: string,
    @Query('action') action: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    return this.pushService.searchAudit(actor, action, limit, page);
  }

  @Get('audit/export')
  @HttpCode(HttpStatus.OK)
  exportAudit(@Query('actor') actor: string, @Query('action') action: string) {
    return this.pushService.exportAudit(actor, action);
  }

  @Get('segments')
  @HttpCode(HttpStatus.OK)
  segments() {
    return this.pushService.listSegments();
  }

  @Get('segments/:id/preview')
  @HttpCode(HttpStatus.OK)
  previewSegment(@Param('id') id: string) {
    return this.pushService.previewSegment(id);
  }

  @Get('campaign/calendar')
  @HttpCode(HttpStatus.OK)
  calendar(@Query('from') from: string, @Query('to') to: string) {
    return this.pushService.listCalendar(from, to);
  }

  @Post('campaign/reschedule/:id')
  @HttpCode(HttpStatus.OK)
  reschedule(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: RescheduleCampaignDto,
  ) {
    this.assertId(id, 'notification');
    return this.pushService.rescheduleCampaign(id, dto, req.user);
  }

  @Get('campaign/running')
  @HttpCode(HttpStatus.OK)
  running() {
    return this.pushService.listRunning();
  }

  @Post('campaign/pause/:id')
  @HttpCode(HttpStatus.OK)
  pause(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.pauseCampaign(id);
  }

  @Post('campaign/resume/:id')
  @HttpCode(HttpStatus.OK)
  resume(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.resumeCampaign(id);
  }

  @Get('analytics/campaigns')
  @HttpCode(HttpStatus.OK)
  measuredCampaigns() {
    return this.pushService.listMeasured();
  }

  @Get('analytics/campaign/:id')
  @HttpCode(HttpStatus.OK)
  scorecard(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.scorecard(id);
  }

  @Get('analytics/categories')
  @HttpCode(HttpStatus.OK)
  categoryHealth() {
    return this.pushService.categoryHealth();
  }

  @Post('campaign/copy/:id')
  @HttpCode(HttpStatus.CREATED)
  copy(@Req() req: Request, @Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.copyCampaign(id, req.user);
  }

  @Post('campaign/cancel/:id')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.cancelCampaign(id);
  }

  @Delete('campaign/delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteCampaign(@Param('id') id: string) {
    this.assertId(id, 'notification');
    return this.pushService.deleteCampaign(id);
  }

  @Post('campaign/preview')
  @HttpCode(HttpStatus.OK)
  preview(@Body() dto: PreviewPushDto) {
    return this.pushService.preview(dto);
  }

  private assertId(id: string, label: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException(`Invalid ${label} id!`);
    }
  }
}
