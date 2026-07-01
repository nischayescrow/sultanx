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

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // async findById(@Param('id') id: string) {
  //   const findPlayer = await this.recentPlayerService.findById(id.trim());

  //   if (!findPlayer) throw new NotFoundException('User do not found!');

  //   return findPlayer;
  // }

  @Get('list')
  @HttpCode(HttpStatus.OK)
  async getRecentPlayers(@Req() req: Request) {
    if (!req.user || !req.user) {
      throw new UnauthorizedException();
    }
    return await this.recentPlayerService.findAllRecentPlayers(req.user);
  }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(
  //   @Body() createRecentPlayerDto: CreateRecentPlayerDto,
  //   @Req() req: Request,
  // ) {
  //   if (!req.user) {
  //     throw new UnauthorizedException();
  //   }

  //   return this.recentPlayerService.create(req.user, createRecentPlayerDto);
  // }

  // @Patch('update/:id')
  // @HttpCode(HttpStatus.OK)
  // updateById(
  //   @Param('id') id: string,
  //   @Body() updateRecentPlayerDto: UpdateRecentPlayerDto,
  // ) {
  //   return this.recentPlayerService.update(id.trim(), updateRecentPlayerDto);
  // }

  // @Delete('delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteById(@Param('id') id: string) {
  //   return this.recentPlayerService.deleteById(id.trim());
  // }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedPlayers(@Req() req: Request) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.recentPlayerService.seed(req.user);
  }
}
