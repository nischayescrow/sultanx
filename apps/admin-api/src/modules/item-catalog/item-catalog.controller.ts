import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '@/common/access/access.decorators';
import { AuthService } from '@/modules/auth/auth.service';
import {
  CatalogDefaultsDto,
  PriceChangeApproveDto,
  PriceChangeRejectDto,
} from './dto/item-catalog.dto';
import { type CatalogCall, ItemCatalogService } from './item-catalog.service';

/**
 * M26c · ADM-15 / 15b / 15c (Live ops › Item catalog). Staff who may open
 * Live Ops pages reach every route here; DriftGame decides who may add or
 * edit (Live Ops), who signs a price off (Bilkesh, LEAD; never the person who
 * asked) and checks bands, ids and lifecycle. Approve re-asks the password.
 * Bodies pass through as they are: DriftGame validates them.
 */
@RequirePermission('liveops', 'read')
@Controller('admin/item-catalog')
export class ItemCatalogController {
  constructor(
    private readonly catalog: ItemCatalogService,
    private readonly auth: AuthService,
  ) {}

  @Get('items')
  list(@Req() req: Request, @Query() query: Record<string, unknown>) {
    return this.catalog.list(callOf(req), query);
  }

  @Get('items/:code')
  item(@Req() req: Request, @Param('code') code: string) {
    return this.catalog.item(callOf(req), code);
  }

  @Get('next-id')
  nextId(@Req() req: Request, @Query('prefix') prefix: string) {
    return this.catalog.nextId(callOf(req), prefix);
  }

  /** ADM-15b Checks panel (nothing is written). */
  @Post('items/check')
  @HttpCode(HttpStatus.OK)
  check(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.catalog.check(callOf(req), body);
  }

  @Post('items')
  create(@Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.catalog.create(callOf(req), body);
  }

  @Patch('items/:code')
  edit(
    @Req() req: Request,
    @Param('code') code: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.catalog.edit(callOf(req), code, body);
  }

  @Get('price-changes')
  priceChanges(@Req() req: Request, @Query() query: Record<string, unknown>) {
    return this.catalog.priceChanges(callOf(req), query);
  }

  /** ADM-15c "Approve · password". */
  @Post('price-changes/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: PriceChangeApproveDto,
  ) {
    await this.auth.assertPassword(req.user, dto.password);
    return this.catalog.approve(callOf(req), id, dto.reason);
  }

  @Post('price-changes/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: PriceChangeRejectDto,
  ) {
    return this.catalog.reject(callOf(req), id, dto.reason);
  }

  /** ADM-15 › Defaults (Garage System › Starter Loadout). */
  @Get('defaults')
  defaults(@Req() req: Request) {
    return this.catalog.defaults(callOf(req));
  }

  @Put('defaults')
  setDefaults(@Req() req: Request, @Body() dto: CatalogDefaultsDto) {
    return this.catalog.setDefaults(
      callOf(req),
      { default_photo: dto.default_photo, default_frame: dto.default_frame },
      dto.reason,
    );
  }
}

function callOf(req: Request): CatalogCall {
  return { authorization: req.headers.authorization };
}
