import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { BuyRenameCardsDto } from './dto/rename-card.dto';
import { RenameCardService } from './rename-card.service';

/** M21 · STO-27 Rename Cards shop (the Store's Rename entry). */
@Controller('rename-cards')
export class RenameCardController {
  constructor(private readonly cards: RenameCardService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  async view(@Req() req: FastifyRequest) {
    return { data: await this.cards.view(this.uid(req)) };
  }

  @Post('purchase')
  @HttpCode(HttpStatus.OK)
  async buy(@Req() req: FastifyRequest, @Body() dto: BuyRenameCardsDto) {
    return {
      data: await this.cards.buy(this.uid(req), dto.cards, dto.idempotencyKey),
    };
  }
}
