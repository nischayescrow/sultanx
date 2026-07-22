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
import type { FastifyRequest } from 'fastify';
import { GameDataTrxnService } from './game-data-transaction.service';
import {
  CreateGameDataTrxnDto,
  UpdateGameDataTrxnDto,
} from './dto/game-data-transaction.dto';

@Controller('game-data-trxn')
export class GameDataTrxnController {
  constructor(private readonly gameDataTrxnService: GameDataTrxnService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.gameDataTrxnService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createGameDataTrxnDto: CreateGameDataTrxnDto,
    @Req() req: FastifyRequest,
  ) {
    if (req.user) {
      createGameDataTrxnDto.userId = req.user;
    }

    return this.gameDataTrxnService.create(createGameDataTrxnDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateGameDataTrxnDto: UpdateGameDataTrxnDto,
  ) {
    return this.gameDataTrxnService.updateById(id, updateGameDataTrxnDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.gameDataTrxnService.deleteById(id.trim());
  }
}
