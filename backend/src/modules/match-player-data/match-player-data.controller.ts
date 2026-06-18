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
  Query,
  Req,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import {
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './dto/create-match-player-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { Request } from 'express';
import { RoomType } from './schemas/match-players-data.schema';

@Controller('match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}
}
