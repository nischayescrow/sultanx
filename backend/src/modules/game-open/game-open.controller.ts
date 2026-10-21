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
  Query,
} from '@nestjs/common';
import {
  CreateGameOpenDto,
  UpdateGameOpenDto,
} from './dto/create-game-open.dto';
import { GameOpenService } from './game-open.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/game-open')
export class GameOpenController {
  constructor(private readonly gameOpenService: GameOpenService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createGameOpenLog(@Body() createGameOpenDto: CreateGameOpenDto) {
    return this.gameOpenService.create(createGameOpenDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllGameOpenLogs(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.gameOpenService.findAll(limit, page, all === 'true');
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneGameOpenLog(@Param('id') id: string) {
    return this.gameOpenService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.gameOpenService.findByUserId(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchGameOpenLogs(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.gameOpenService.findAll(limit, page, false);
    }

    return this.gameOpenService.search(text.trim(), limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateGameOpenLog(
    @Param('id') id: string,
    @Body() updateGameOpenDto: UpdateGameOpenDto,
  ) {
    return this.gameOpenService.updateById(id.trim(), updateGameOpenDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeGameOpenLog(@Param('id') id: string) {
    return this.gameOpenService.deleteById(id.trim());
  }

  @Delete('delete/user/:id')
  @HttpCode(HttpStatus.OK)
  removeGameOpenLogsByUser(@Param('id') id: string) {
    return this.gameOpenService.deleteByUserId(id.trim());
  }
}
