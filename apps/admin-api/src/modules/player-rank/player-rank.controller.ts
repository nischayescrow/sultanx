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
import {
  CreatePlayerRankDto,
  UpdatePlayerRankDto,
} from './dto/create-playerrank.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('progression')
@Controller('admin/playerrank')
export class PlayerRankController {
  constructor(private readonly playerRankService: PlayerRankService) {}

  // <============== GameMode ==============>
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createPlayerLevel(@Body() createPlayerRankDto: CreatePlayerRankDto) {
    return this.playerRankService.create(createPlayerRankDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllLevel(@Query('limit') limit: number, @Query('page') page: number) {
    return this.playerRankService.findAll(limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneLevel(@Param('id') id: string) {
    return this.playerRankService.findById(id);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.playerRankService.findAll(limit, page);
    }

    return this.playerRankService.search(text, limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updatePlayerLevel(
    @Param('id') id: string,
    @Body() updatePlayerRankDto: UpdatePlayerRankDto,
  ) {
    return this.playerRankService.updateById(id, updatePlayerRankDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removePlayerLevel(@Param('id') id: string) {
    return this.playerRankService.deleteById(id);
  }
}
