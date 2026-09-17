import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ChallengeService } from './challenge.service';

@Controller('challenge')
export class ChallengeController {
  constructor(private readonly challengeService: ChallengeService) {}

  /** Free-to-play micro-challenges list with timing from score config. */
  @Get('/all')
  @HttpCode(HttpStatus.OK)
  findAll(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.challengeService.findAll(req.user);
  }
}
