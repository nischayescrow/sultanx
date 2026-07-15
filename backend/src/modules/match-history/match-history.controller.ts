import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpStatus,
  HttpCode,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { MatchHistoryService } from './match-history.service';
import { CreateMatchHistoryDto } from './dto/create-match-history.dto';
import { FrontEndUpdateMatchDto } from './dto/front-end-update-match-history.dto';
import type { Request } from 'express';

@Controller('match-history')
export class MatchHistoryController {
  constructor(private readonly matchHistoryService: MatchHistoryService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.matchHistoryService.findById(id.trim());
  }

  @Get('room/:id')
  @HttpCode(HttpStatus.OK)
  findByRoomId(@Param('id') id: string) {
    return this.matchHistoryService.findByRoomId(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createMatchHistoryDto: CreateMatchHistoryDto,
    @Req() req: Request,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchHistoryService.create(req.user.id, createMatchHistoryDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateMatchHistoryDto: FrontEndUpdateMatchDto,
  ) {
    return this.matchHistoryService.updateById(
      id.trim(),
      updateMatchHistoryDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.matchHistoryService.deleteById(id.trim());
  }
}
