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
import { GameDataService } from './gameData.service';
import { CreateGameDataDto, UpdateGameDataDto } from './dto/gameData.dto';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('game-data')
export class GameDataController {
  constructor(private readonly gameDataService: GameDataService) {}

  /** Fetches one GameData document, optionally with combo children. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Query('includeComboItems') includeComboItems?: string,
  ) {
    const withCombo =
      includeComboItems === 'true' || includeComboItems === '1';
    return this.gameDataService.findById(id, undefined, withCombo);
  }

  /** Paginated GameData listing for admin/tools. */
  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('includeComboItems') includeComboItems?: string,
  ) {
    const withCombo =
      includeComboItems === 'true' || includeComboItems === '1';
    return this.gameDataService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
      withCombo,
    );
  }

  /** Creates a new GameData reward definition. */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createGameDataDto: CreateGameDataDto) {
    return this.gameDataService.create(createGameDataDto);
  }

  /** Updates an existing GameData document. */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateGameDataDto: UpdateGameDataDto,
  ) {
    return this.gameDataService.updateById(id, updateGameDataDto);
  }

  /** Removes a GameData document by id. */
  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.gameDataService.deleteById(id);
  }
}
