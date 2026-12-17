import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { AuthService } from '@/modules/auth/auth.service';
import {
  ConfigApproveDto,
  ConfigActivateDto,
  CreateConfigDraftDto,
  StoreRestDto,
  ValidateConfigDto,
} from './dto/game-config.dto';
import {
  type AppStatusAction,
  GameConfigService,
  type StaffCall,
} from './game-config.service';

/**
 * Staff who may open config pages reach every key here. DriftGame decides
 * who may draft, activate or approve each key (registry editors, LEAD
 * approval), with the caller's own token.
 */
@RequirePermission('liveops', 'read')
@Controller('admin/game-config')
export class GameConfigController {
  constructor(
    private readonly gameConfig: GameConfigService,
    private readonly auth: AuthService,
  ) {}

  @Get('keys')
  @HttpCode(HttpStatus.OK)
  listKeys(@Req() req: Request) {
    return this.gameConfig.listKeys(callOf(req));
  }

  /** ADM-40: the item catalog (ids, names, rarity, source) the pass editor checks tiers against. */
  @Get('catalog')
  @HttpCode(HttpStatus.OK)
  catalog(@Req() req: Request) {
    return this.gameConfig.catalogItems(callOf(req));
  }

  /** The admin server's clock (ISO), so pages compute pass status on server time, not the browser's. */
  @Get('now')
  @HttpCode(HttpStatus.OK)
  now() {
    return { data: this.gameConfig.now() };
  }

  /** ADM-08/09: maintenance state and version policy. */
  @Get('app-status')
  @HttpCode(HttpStatus.OK)
  appStatus(@Req() req: Request) {
    return this.gameConfig.appStatus(callOf(req));
  }

  @Post('maintenance/schedule')
  @HttpCode(HttpStatus.OK)
  schedule(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.action('schedule', req, body);
  }

  @Delete('maintenance/schedule')
  @HttpCode(HttpStatus.OK)
  cancelSchedule(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.action('cancel', req, body);
  }

  @Post('maintenance/emergency')
  @HttpCode(HttpStatus.OK)
  emergency(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.action('emergency', req, body);
  }

  @Post('maintenance/end')
  @HttpCode(HttpStatus.OK)
  endMaintenance(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.action('end', req, body);
  }

  @Patch('version-policy')
  @HttpCode(HttpStatus.OK)
  versionPolicy(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.action('versionPolicy', req, body);
  }

  @Post('version-policy/releases')
  @HttpCode(HttpStatus.OK)
  release(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.action('release', req, body);
  }

  @Get('prosperity/next-season-start')
  @HttpCode(HttpStatus.OK)
  async prosperityNextStart() {
    return { data: await this.gameConfig.prosperityNextStart() };
  }

  /** ADM-44 week list (game `GET /reward/admin/weeks`): 1–52 weeks, default 12. */
  @Get('daily-reward/weeks')
  @HttpCode(HttpStatus.OK)
  dailyRewardWeeks(@Req() req: Request, @Query('count') count?: string) {
    const n = Number(count ?? 12);
    const weeks = Number.isInteger(n) && n >= 1 && n <= 52 ? n : 12;
    return this.gameConfig.dailyRewardWeeks(weeks, callOf(req));
  }

  /** ADM-46: players per achievement tier, tier RC, titles missing from the catalog. */
  @Get('achievements/stats')
  @HttpCode(HttpStatus.OK)
  achievementStats(@Req() req: Request) {
    return this.gameConfig.achievementStats(callOf(req));
  }

  /** ADM-33 / 35: EV-039 exposures per arm and the SRM check (read only). */
  @Get('ab-exposures')
  @HttpCode(HttpStatus.OK)
  abExposures(@Req() req: Request) {
    return this.gameConfig.abExposures(callOf(req));
  }

  /** ADM-13 Friday retro: pools, coverage, curated proposals, rest + Re-Drop picks (game `/store/admin/retro`). */
  @Get('store-retro')
  @HttpCode(HttpStatus.OK)
  storeRetro(@Req() req: Request) {
    return this.gameConfig.storeRetro(callOf(req));
  }

  /** ADM-13: rest approved candidates (game `/store/admin/archive`, LIVE_OPS). */
  @Post('store-rest')
  @HttpCode(HttpStatus.OK)
  storeRest(@Req() req: Request, @Body() dto: StoreRestDto) {
    return this.gameConfig.storeRest(dto.items, callOf(req, dto.reason));
  }

  /** ADM-12: live deals, catalog share, next sale (game `/store/admin/deals`). */
  @Get('store-deals')
  @HttpCode(HttpStatus.OK)
  storeDeals(@Req() req: Request) {
    return this.gameConfig.storeDeals(callOf(req));
  }

  /** ADM-12 Checks panel for one proposed deal row (game `/store/admin/deal-check`). */
  @Get('store-deal-check')
  @HttpCode(HttpStatus.OK)
  storeDealCheck(
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>,
  ) {
    return this.gameConfig.storeDealCheck(query, callOf(req));
  }

  /** ADM-51: backgrounds in the build, what the Lobby shows now, the next schedule (game `/config/admin/lobby-backgrounds`). */
  @Get('lobby-backgrounds')
  @HttpCode(HttpStatus.OK)
  lobbyBackgrounds(@Req() req: Request) {
    return this.gameConfig.lobbyBackgrounds(callOf(req));
  }

  @Get(':key')
  @HttpCode(HttpStatus.OK)
  getKey(@Req() req: Request, @Param('key') key: string) {
    return this.gameConfig.getKey(key, callOf(req));
  }

  @Get(':key/:version')
  @HttpCode(HttpStatus.OK)
  getVersion(
    @Req() req: Request,
    @Param('key') key: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.gameConfig.getVersion(key, version, callOf(req));
  }

  @Post(':key/validate')
  @HttpCode(HttpStatus.OK)
  validate(
    @Req() req: Request,
    @Param('key') key: string,
    @Body() dto: ValidateConfigDto,
  ) {
    return this.gameConfig.validate(key, dto.payload, callOf(req));
  }

  @Post(':key/draft')
  @HttpCode(HttpStatus.CREATED)
  createDraft(
    @Req() req: Request,
    @Param('key') key: string,
    @Body() dto: CreateConfigDraftDto,
  ) {
    return this.gameConfig.createDraft(
      key,
      dto.payload,
      callOf(req, dto.reason),
      dto.baseVersion,
    );
  }

  /**
   * LEAD (or ADMIN) sign-off, after the approver's password is checked
   * again (decision 2026-10-22); DriftGame refuses other roles.
   */
  @Post(':key/:version/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Req() req: Request,
    @Param('key') key: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() dto: ConfigApproveDto,
  ) {
    await this.auth.assertPassword(req.user, dto.password);
    return this.gameConfig.approve(key, version, callOf(req, dto.reason));
  }

  /** Activates a draft, or an older version (rollback). */
  @Post(':key/:version/activate')
  @HttpCode(HttpStatus.OK)
  activate(
    @Req() req: Request,
    @Param('key') key: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() dto: ConfigActivateDto,
  ) {
    return this.gameConfig.activate(
      key,
      version,
      callOf(req, dto.reason),
      dto.baseVersion,
    );
  }

  private action(
    action: AppStatusAction,
    req: Request,
    body: Record<string, unknown> | undefined,
  ) {
    return this.gameConfig.appStatusAction(action, body ?? {}, callOf(req));
  }
}

function callOf(req: Request, reason?: string): StaffCall {
  return { authorization: req.headers.authorization, reason: reason ?? null };
}
