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
  CreatePlateAuctionDto,
  PlacePlateBidDto,
  PlateAuctionIdParamDto,
} from './dto/plate-auction.dto';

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

  @Get('me/bids')
  @HttpCode(HttpStatus.OK)
  findMyBids(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.findMyBids(req.user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  createAuction(
    @Req() req: FastifyRequest,
    @Body() dto: CreatePlateAuctionDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.createAuction(dto);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  findById(@Req() req: FastifyRequest, @Param() params: PlateAuctionIdParamDto) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.plateAuctionService.findById(params.id);
  }

  @Post(':id/bids')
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
