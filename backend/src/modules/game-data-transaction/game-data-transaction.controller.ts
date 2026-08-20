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
  Req,
} from '@nestjs/common';
import { GameDataTrxnService } from './game-data-transaction.service';

@Controller('game-data-trxn')
export class GameDataTrxnController {
  constructor(private readonly gameDataTrxnService: GameDataTrxnService) {}
}
