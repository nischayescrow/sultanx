import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
 * Player-facing auction routes only.
 * Auction documents are created/updated by admin (Mongo or admin app) — no POST / here.
 * Bidding uses POST :id/bids; live feed uses socket subscribe events.
 */
@Controller('plate-auction')
export class PlateAuctionController {
  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  @Get('active')
  @HttpCode(HttpStatus.OK)
  findActive(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.findActive();
  }

  @Get('bids/my')
  @HttpCode(HttpStatus.OK)
  findMyBids(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.findMyBids(req.user);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  findById(
    @Req() req: FastifyRequest,
    @Param() params: PlateAuctionIdParamDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.findById(params.id);
  }

  @Post(':id/place-bid')
  @HttpCode(HttpStatus.OK)
  placeBid(
    @Req() req: FastifyRequest,
    @Param() params: PlateAuctionIdParamDto,
    @Body() dto: PlacePlateBidDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.placeBid(req.user, params.id, dto);
  }
}
