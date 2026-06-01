import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PlayerRankService } from './player-rank.service';

@Controller('playerrank')
export class PlayerRankController {
  constructor(private readonly playerRankService: PlayerRankService) {}
}
