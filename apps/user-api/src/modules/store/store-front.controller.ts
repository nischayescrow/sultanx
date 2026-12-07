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
  CAR_CODE,
  ITEM_CODE,
  StoreDealCheckQueryDto,
  StoreDetailQueryDto,
  StoreListQueryDto,
  StorePurchaseDto,
  StoreQuoteDto,
  StoreRentDto,
  StoreRestDto,
  StoreTestDriveBeatDto,
  StoreTestDriveStartDto,
} from './dto/store-front.dto';
import { StoreFrontService } from './front/store-front.service';
import { StorePurchaseService } from './purchase/store-purchase.service';
import { StoreRentalService } from './rental/store-rental.service';
import { StoreRentService } from './rental/store-rent.service';
import { StoreTestDriveService } from './rental/store-test-drive.service';
import { WishlistNoticeService } from './front/wishlist-notice.service';
import { StoreDealsAdminService } from './front/store-deals-admin.service';
import { StoreRetroAdminService } from './front/store-retro-admin.service';

const SESSION = /^[0-9a-f-]{36}$/;
const sessionId = (raw: string) => {
  if (!SESSION.test(raw)) {
    throw new BadRequestException({
      code: 'BAD_SESSION_ID',
      message: 'Expected a test drive session id',
    });
  }
  return raw;
};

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
    private readonly rent: StoreRentService,
    private readonly testDrives: StoreTestDriveService,
    private readonly wishNotices: WishlistNoticeService,
    private readonly deals: StoreDealsAdminService,
    private readonly retro: StoreRetroAdminService,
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
    return this.purchase.quote(
      req.user,
      body.itemCode,
      body.currency,
      body.priceVersion,
    );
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

  /** M22 ECO-05e/f/g: the in-app wishlist notice card (null when none). */
  @Get('wishlist/notice')
  getWishNotice(@Req() req: FastifyRequest) {
    return this.wishNotices.current(req.user);
  }

  @Post('wishlist/notice/dismiss')
  @HttpCode(HttpStatus.OK)
  dismissWishNotice(@Req() req: FastifyRequest) {
    return this.wishNotices.dismiss(req.user);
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
  async getRentals(@Req() req: FastifyRequest) {
    // a term that ran out a moment ago ends before the list is read
    await this.rent.expireDue(req.user);
    return this.rentals.list(req.user);
  }

  /** G07 STO-07: rent a car for 1 / 3 / 7 days (RG, never discounted). */
  @Post('rentals')
  @HttpCode(HttpStatus.OK)
  rentCar(@Req() req: FastifyRequest, @Body() body: StoreRentDto) {
    return this.rent.rent(req.user, body);
  }

  /** Day 5 rental: the first drive starts the timer and puts the car in. */
  @Post('rentals/:id/start')
  @HttpCode(HttpStatus.OK)
  startRental(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.rent.startDaily(req.user, id);
  }

  /** INV-02: the rental-ended notice was shown. */
  @Post('rentals/:id/seen')
  @HttpCode(HttpStatus.OK)
  rentalSeen(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.rent.seen(req.user, id);
  }

  /**
   * BF18 · Car Trial #10: STO-08 (the 3rd-rental honest math) was shown for
   * this car; the car detail stops asking for it (once per car).
   */
  @Post('rentals/nudge/:code')
  @HttpCode(HttpStatus.OK)
  rentNudgeShown(@Req() req: FastifyRequest, @Param('code') raw: string) {
    if (!CAR_CODE.test(raw)) code('bad');
    return this.rent.nudgeShown(req.user, raw);
  }

  /** G07 STO-06: open a Test Drive (Training with that car). */
  @Post('test-drives')
  @HttpCode(HttpStatus.OK)
  startTestDrive(
    @Req() req: FastifyRequest,
    @Body() body: StoreTestDriveStartDto,
  ) {
    return this.testDrives.start(req.user, body.carCode);
  }

  @Post('test-drives/:sessionId/beat')
  @HttpCode(HttpStatus.OK)
  beatTestDrive(
    @Req() req: FastifyRequest,
    @Param('sessionId') raw: string,
    @Body() body: StoreTestDriveBeatDto,
  ) {
    return this.testDrives.beat(req.user, sessionId(raw), body.drivenS);
  }

  @Post('test-drives/:sessionId/end')
  @HttpCode(HttpStatus.OK)
  endTestDrive(
    @Req() req: FastifyRequest,
    @Param('sessionId') raw: string,
    @Body() body: StoreTestDriveBeatDto,
  ) {
    return this.testDrives.end(req.user, sessionId(raw), body.drivenS);
  }

  /** NT-014: the Test Drive card was shown on the Store pedestal car. */
  @Post('test-drives/card/:code')
  @HttpCode(HttpStatus.OK)
  testDriveCard(@Req() req: FastifyRequest, @Param('code') raw: string) {
    if (!CAR_CODE.test(raw)) code('bad');
    return this.testDrives.cardShown(req.user, raw);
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

  /** ADM-13 Friday retro: pools, coverage, next week's curated proposals, rest + Re-Drop picks (M26). */
  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD)
  @Get('admin/retro')
  adminRetro() {
    return this.retro.retro();
  }

  /** ADM-12 Deals and bundles: live now, catalog share, next sale (M26). */
  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD)
  @Get('admin/deals')
  adminDeals() {
    return this.deals.overview();
  }

  /** ADM-12 Checks panel: Discount Engine rules for one proposed deal row. */
  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD)
  @Get('admin/deal-check')
  adminDealCheck(@Query() q: StoreDealCheckQueryDto) {
    return this.deals.check(q);
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('admin/archive')
  @HttpCode(HttpStatus.OK)
  adminRest(@Req() req: FastifyRequest, @Body() body: StoreRestDto) {
    return this.front.adminRest(body.items, req.user);
  }
}
