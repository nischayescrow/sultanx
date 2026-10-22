import {
  Controller,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { GameDataTrxnService } from './game-data-transaction.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/game-data-transaction')
export class GameDataTrxnController {
  constructor(private readonly gameDataTrxnService: GameDataTrxnService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameDataTrxns(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.gameDataTrxnService.findAll(limit, page, all === 'true');
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findGameDataTrxnById(@Param('id') id: string) {
    return this.gameDataTrxnService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findGameDataTrxnsByUserId(@Param('id') id: string) {
    return this.gameDataTrxnService.findByUserId(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchGameDataTrxns(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.gameDataTrxnService.findAll(limit, page, false);
    }

    return this.gameDataTrxnService.search(text.trim(), limit, page);
  }
}
