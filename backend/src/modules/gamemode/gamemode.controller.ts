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
import { GamemodeService } from './gamemode.service';
import {
  CreateGameModeDto,
  UpdateGameModeDto,
} from './dto/create-gamemode.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('liveops')
@Controller('admin/gamemode')
export class GamemodeController {
  constructor(private readonly gamemodeService: GamemodeService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createGameMode(@Body() createGameModeDto: CreateGameModeDto) {
    return this.gamemodeService.create(createGameModeDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameMode(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.gamemodeService.findAll(limit, page, all);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneGameMode(@Param('id') id: string) {
    return this.gamemodeService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchGameModes(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.gamemodeService.findAll(limit, page, false);
    }

    return this.gamemodeService.search(text.trim(), limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateGameMode(
    @Param('id') id: string,
    @Body() updateGameModeDto: UpdateGameModeDto,
  ) {
    return this.gamemodeService.updateById(id.trim(), updateGameModeDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeGameMode(@Param('id') id: string) {
    return this.gamemodeService.deleteById(id.trim());
  }
}
