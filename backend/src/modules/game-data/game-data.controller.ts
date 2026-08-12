import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CreateGameDataDto,
  UpdateGameDataDto,
} from './dto/create-game-data.dto';
import { SearchGameDataQueryDto } from './dto/search-game-data.dto';
import { GameDataService } from './game-data.service';

@Controller('admin/game-data')
export class GameDataController {
  constructor(private readonly gameDataService: GameDataService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateGameDataDto) {
    return this.gameDataService.create(dto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.gameDataService.findAll(limit, page, all);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.gameDataService.findById(id);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(@Query() query: SearchGameDataQueryDto) {
    if (!query.text?.trim())
      return this.gameDataService.findAll(query.limit, query.page, false);

    return this.gameDataService.search({
      text: query.text,
      source: query.source,
      assetType: query.assetType,
      assetRarity: query.assetRarity,
      isActive: query.isActive,
      limit: query.limit,
      page: query.page,
    });
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  update(@Param('id') id: string, @Body() dto: UpdateGameDataDto) {
    return this.gameDataService.updateById(id, dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  delete(@Param('id') id: string) {
    return this.gameDataService.deleteById(id);
  }
}
