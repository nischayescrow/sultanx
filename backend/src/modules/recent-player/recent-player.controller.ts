import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Req,
  UnauthorizedException,
  Query,
} from '@nestjs/common';
import { RecentPlayerService } from './recent-player.service';
import {
  CreateRecentPlayerDto,
  UpdateRecentPlayerDto,
} from './dto/create-recent-player.dto';
import type { Request } from 'express';

@Controller('recent-player')
export class RecentPlayerController {
  constructor(private readonly recentPlayerService: RecentPlayerService) {}

  @Get('list')
  @HttpCode(HttpStatus.OK)
  async getRecentPlayers(@Req() req: Request) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }
    return await this.recentPlayerService.findAllRecentPlayers(req.user);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedPlayers(@Req() req: Request) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.recentPlayerService.seed(req.user);
  }
}
