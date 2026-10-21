import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { ActivateConfigDto, CreateConfigDraftDto } from './dto/game-config.dto';
import { GameConfigService } from './game-config.service';

/**
 * Live Ops and Design staff can open every key. Who may write a key comes
 * from DriftGame's registry `editors` (checked in the service).
 */
@RequirePermission('liveops', 'read')
@Controller('admin/game-config')
export class GameConfigController {
  constructor(private readonly gameConfig: GameConfigService) {}

  @Get('keys')
  @HttpCode(HttpStatus.OK)
  listKeys() {
    return this.gameConfig.listKeys();
  }

  @Get('prosperity/next-season-start')
  @HttpCode(HttpStatus.OK)
  async prosperityNextStart() {
    return { data: await this.gameConfig.prosperityNextStart() };
  }

  @Get(':key')
  @HttpCode(HttpStatus.OK)
  getKey(@Param('key') key: string) {
    return this.gameConfig.getKey(key);
  }

  @Get(':key/:version')
  @HttpCode(HttpStatus.OK)
  getVersion(
    @Param('key') key: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.gameConfig.getVersion(key, version);
  }

  @Post(':key/draft')
  @HttpCode(HttpStatus.CREATED)
  createDraft(
    @Req() req: Request,
    @Param('key') key: string,
    @Body() dto: CreateConfigDraftDto,
  ) {
    return this.gameConfig.createDraft(key, dto.payload, {
      actorId: req.user,
      role: req.staffRole,
      reason: dto.reason ?? null,
    });
  }

  /** Activates a draft, or an older version (rollback). */
  @Post(':key/:version/activate')
  @HttpCode(HttpStatus.OK)
  activate(
    @Req() req: Request,
    @Param('key') key: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() dto: ActivateConfigDto,
  ) {
    return this.gameConfig.activate(key, version, {
      actorId: req.user,
      role: req.staffRole,
      reason: dto.reason ?? null,
    });
  }
}
