import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '../user/schemas/user.schema';
import {
  ITEM_CODE,
  StoreDetailQueryDto,
  StoreListQueryDto,
  StorePurchaseDto,
  StoreQuoteDto,
  StoreRestDto,
} from './dto/store-front.dto';
import { StoreFrontService } from './front/store-front.service';
import { StorePurchaseService } from './purchase/store-purchase.service';
import { StoreRentalService } from './rental/store-rental.service';

const code = (raw: string) => {
  if (!ITEM_CODE.test(raw)) {
    throw new BadRequestException({
      code: 'BAD_ITEM_CODE',
      message: 'Expected an item id (PREFIX-###)',
    });
  }
  return raw;
};

/**
 * M17 · Store front and RC/RG spend (STO-01…05, 09…13, 18, 19, 28–30).
 * Client note: docs/m17-store-client-changes.md.
 */
@Controller('store')
export class StoreFrontController {
  constructor(
    private readonly front: StoreFrontService,
    private readonly purchase: StorePurchaseService,
    private readonly rentals: StoreRentalService,
  ) {}

  @Get('front')
  getFront(@Req() req: FastifyRequest) {
    return this.front.front(req.user);
  }

  @Get('drop')
  getDrop(@Req() req: FastifyRequest) {
    return this.front.drop(req.user);
  }

  @Get('showroom')
  getShowroom(@Req() req: FastifyRequest) {
    return this.front.showroom(req.user);
  }

  @Get('catalog')
  getCatalog(@Req() req: FastifyRequest, @Query() q: StoreListQueryDto) {
    return this.front.catalog(req.user, q);
  }

  @Get('souk')
  getSouk(@Req() req: FastifyRequest) {
    return this.front.souk(req.user);
  }

  @Get('souk/:group')
  getSoukCatalog(
    @Req() req: FastifyRequest,
    @Param('group') group: string,
    @Query() q: StoreListQueryDto,
  ) {
    return this.front.soukCatalog(req.user, group, q);
  }

  @Get('stickers')
  getStickers(@Req() req: FastifyRequest, @Query() q: StoreListQueryDto) {
    return this.front.stickers(req.user, q);
  }

  @Get('archive')
  getArchive(@Req() req: FastifyRequest, @Query() q: StoreListQueryDto) {
    return this.front.archive(
      req.user,
      q.space === 'cars' ? 'cars' : 'items',
      q,
    );
  }

  @Post('archive/:code/vote')
  @HttpCode(HttpStatus.OK)
  vote(@Req() req: FastifyRequest, @Param('code') raw: string) {
    return this.front.vote(req.user, code(raw));
  }

  @Get('earned')
  getEarned(@Req() req: FastifyRequest) {
    return this.front.earned(req.user);
  }

  @Get('item/:code')
  getItem(
    @Req() req: FastifyRequest,
    @Param('code') raw: string,
    @Query() q: StoreDetailQueryDto,
  ) {
    return this.front.detail(req.user, code(raw), q.surface);
  }

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  quote(@Req() req: FastifyRequest, @Body() body: StoreQuoteDto) {
    return this.purchase.quote(req.user, body.itemCode, body.currency);
  }

  @Post('purchase')
  @HttpCode(HttpStatus.OK)
  buy(@Req() req: FastifyRequest, @Body() body: StorePurchaseDto) {
    return this.purchase.buyItem(req.user, body);
  }

  @Get('orders/:id')
  getOrder(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.purchase.order(req.user, id);
  }

  @Get('wishlist')
  getWishlist(@Req() req: FastifyRequest) {
    return this.front.wishlist(req.user);
  }

  @Put('wishlist/:code')
  addWish(@Req() req: FastifyRequest, @Param('code') raw: string) {
    return this.front.setWish(req.user, code(raw), true);
  }

  @Delete('wishlist/:code')
  removeWish(@Req() req: FastifyRequest, @Param('code') raw: string) {
    return this.front.setWish(req.user, code(raw), false);
  }

  @Get('rentals')
  getRentals(@Req() req: FastifyRequest) {
    return this.rentals.list(req.user);
  }

  @Post('rentals/:id/start')
  @HttpCode(HttpStatus.OK)
  startRental(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.rentals.start(req.user, id);
  }

  // ------------------------------------------------- live ops (no ADM UI yet: M26)

  @AdminRead(UserRole.LIVE_OPS)
  @Get('admin/state')
  adminState() {
    return this.front.adminState();
  }

  @AdminRead(UserRole.LIVE_OPS)
  @Get('admin/rest-candidates')
  adminRestCandidates() {
    return this.front.adminRestCandidates();
  }

  @AdminRead(UserRole.LIVE_OPS)
  @Get('admin/redrop-candidates')
  adminRedropCandidates() {
    return this.front.adminRedropCandidates();
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('admin/archive')
  @HttpCode(HttpStatus.OK)
  adminRest(@Req() req: FastifyRequest, @Body() body: StoreRestDto) {
    return this.front.adminRest(body.items, req.user);
  }
}
