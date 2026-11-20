import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PlateAuctionService } from './plate-auction.service';
import {
  PlacePlateBidDto,
  PlateAuctionIdParamDto,
} from './dto/plate-auction.dto';

/**
 * Crown auctions, player side (STO-24/25/26; M20). Auctions are released by
 * live ops (admin controller); the live feed also streams over the socket
 * rooms in `socket/types/plate-auction-socket.type.ts`.
 */
@Controller('plate-auction')
export class PlateAuctionController {
  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** STO-24: live, then upcoming. */
  @Get('active')
  @HttpCode(HttpStatus.OK)
  findActive(@Req() req: FastifyRequest) {
    return this.plateAuctionService.findActive(this.uid(req));
  }

  /** STO-26 My bids. */
  @Get('bids/my')
  @HttpCode(HttpStatus.OK)
  findMyBids(@Req() req: FastifyRequest) {
    return this.plateAuctionService.findMyBids(this.uid(req));
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  findById(
    @Req() req: FastifyRequest,
    @Param() params: PlateAuctionIdParamDto,
  ) {
    return this.plateAuctionService.findById(params.id, this.uid(req));
  }

  /** STO-25 bid feed. */
  @Get(':id/bids')
  @HttpCode(HttpStatus.OK)
  feed(
    @Req() req: FastifyRequest,
    @Param() params: PlateAuctionIdParamDto,
    @Query('limit') limit?: string,
  ) {
    return this.plateAuctionService.feed(
      params.id,
      this.uid(req),
      Number(limit) || 30,
    );
  }

  /** Bid or Max bid: `amount` is the Captain's max. */
  @Post(':id/place-bid')
  @HttpCode(HttpStatus.OK)
  placeBid(
    @Req() req: FastifyRequest,
    @Param() params: PlateAuctionIdParamDto,
    @Body() dto: PlacePlateBidDto,
  ) {
    return this.plateAuctionService.placeBid(this.uid(req), params.id, dto);
  }

  /** STO-26 win popup seen (`win_seen_at`): once per Captain, any device. */
  @Post(':id/win-seen')
  @HttpCode(HttpStatus.OK)
  winSeen(@Req() req: FastifyRequest, @Param() params: PlateAuctionIdParamDto) {
    return this.plateAuctionService.markWinSeen(params.id, this.uid(req));
  }

  /** STO-24 Remind me (upcoming auctions); one push when it opens. */
  @Post(':id/remind')
  @HttpCode(HttpStatus.OK)
  remind(@Req() req: FastifyRequest, @Param() params: PlateAuctionIdParamDto) {
    return this.plateAuctionService.remind(params.id, this.uid(req));
  }

  @Delete(':id/remind')
  @HttpCode(HttpStatus.OK)
  unremind(
    @Req() req: FastifyRequest,
    @Param() params: PlateAuctionIdParamDto,
  ) {
    return this.plateAuctionService.unremind(params.id, this.uid(req));
  }
}
