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
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './dto/create-match-player-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';

@Controller('admin/match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createMatchPlayerData(@Body() createMatchPlayerDataDto: CreateMatchPlayerDataDto) {
    return this.matchPlayerDataService.create(createMatchPlayerDataDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllMatchPlayerData(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.matchPlayerDataService.findAll(limit, page, all === 'true');
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findMatchPlayerDataById(@Param('id') id: string) {
    return this.matchPlayerDataService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findMatchPlayerDataByUserId(@Param('id') id: string) {
    return this.matchPlayerDataService.findByUserId(id.trim());
  }

  @Get('match/:id')
  @HttpCode(HttpStatus.OK)
  findMatchPlayerDataByMatchId(@Param('id') id: string) {
    return this.matchPlayerDataService.findByMatchId(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchMatchPlayerData(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.matchPlayerDataService.findAll(limit, page, false);
    }

    return this.matchPlayerDataService.search(text.trim(), limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateMatchPlayerData(
    @Param('id') id: string,
    @Body() updateMatchPlayerDataDto: UpdateMatchPlayerDataDto,
  ) {
    return this.matchPlayerDataService.updateById(
      id.trim(),
      updateMatchPlayerDataDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeMatchPlayerData(@Param('id') id: string) {
    return this.matchPlayerDataService.deleteById(id.trim());
  }

  @Delete('delete/user/:id')
  @HttpCode(HttpStatus.OK)
  removeMatchPlayerDataByUser(@Param('id') id: string) {
    return this.matchPlayerDataService.deleteByUserId(id.trim());
  }
}
