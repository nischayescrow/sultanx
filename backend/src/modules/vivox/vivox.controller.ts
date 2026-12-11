import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { VivoxTokenDto } from './dto/vivox-token.dto';
import { VivoxService } from './vivox.service';

/** 30 tokens a minute per player: one login, then one join per channel. */
const VIVOX_THROTTLE = { default: { limit: 30, ttl: 60_000 } } as const;

@Controller('vivox')
export class VivoxController {
  constructor(private readonly vivox: VivoxService) {}

  /** A Vivox Access Token for the signed-in player (A27). */
  @Post('token')
  @HttpCode(HttpStatus.OK)
  @Throttle(VIVOX_THROTTLE)
  token(@Body() body: VivoxTokenDto, @Req() req: FastifyRequest) {
    if (!req?.user) throw new UnauthorizedException();
    return this.vivox.token(req.user, body);
  }
}
